/**
 * app/api/cv-sender/send/route.ts
 * API endpoint POST para programar el envío automático de un CV
 *
 * Recibe:
 *   - userId: ID del usuario en Supabase
 *   - companyUrl: URL de la empresa destino
 *   - jobTitle: Puesto al que aplica (opcional)
 *   - priority: "normal" | "prioritario" (opcional)
 *   - useAIPersonalization: boolean (opcional)
 *
 * Devuelve:
 *   - jobId: ID del job en BullMQ
 *   - estimatedTime: Fecha/hora estimada de envío
 *   - positionInQueue: Posición en la cola
 *   - rateLimitInfo: Información sobre el límite restante del usuario
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { scheduleCV, getNextBusinessHour } from "@/lib/cv-sender/scheduler";
import { checkRateLimit, getUserPlan } from "@/lib/cv-sender/rate-limiter";
import { addCVJob } from "@/lib/cv-sender/queue";
import { canSendToCompany } from "@/lib/cv-sender/tracker";
import { motivoParaNoEnviar } from "@/lib/cv-sender/direccion-segura";
import { esOfertaDePortal, motivoPortalDeEmpleo } from "@/lib/job-search/portales-empleo";
import { secretIguales } from "@/lib/secret-compare";
import { correoSinVerificar } from "@/lib/auth-server";

// ─── Programa empresas adicionales en background para "cada4días" ─────────────
async function programarEmpresasAdicionales(opts: {
  userId: string;
  jobTitle: string;
  companyEmail: string; // excluir esta empresa (ya programada)
  priority?: "normal" | "prioritario";
  useAIPersonalization?: boolean;
  userPlan: "free" | "basico" | "esencial" | "pro" | "empresa";
}) {
  try {
    const { buscarOfertasReales } = await import("@/lib/job-search/real-search");

    // DÓNDE BUSCAR. Antes iba fijo a "España", y ahí había dos errores: el
    // segundo parámetro es una CIUDAD, no un país (así que "España" no es un
    // valor válido para ese hueco), y además la aplicación no es solo española
    // — un usuario de Berlín que activaba el envío automático recibía empresas
    // españolas durante dos semanas.
    //
    // Se usa la ciudad de su perfil. Si no la ha rellenado se deja vacío, que
    // es lo que el buscador entiende como "en cualquier sitio": mejor eso que
    // mandarle a un país donde no vive.
    const supabaseCiudad = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    const { data: perfilUbicacion } = await supabaseCiudad
      .from("profiles")
      .select("ciudad")
      .eq("id", opts.userId)
      .maybeSingle();
    const ciudadUsuario = (perfilUbicacion?.ciudad || "").trim();

    const ofertas = await buscarOfertasReales(opts.jobTitle, ciudadUsuario, 15);

    // Filtrar: con email, no contactada recientemente, distinta a la ya programada
    const candidatas = ofertas.filter(o =>
      o.emailEmpresa &&
      !esOfertaDePortal({ empresa: o.empresa, correo: o.emailEmpresa }) &&
      o.emailEmpresa !== opts.companyEmail
    );

    let diasOffset = 4;
    let programadas = 0;

    for (const oferta of candidatas) {
      if (programadas >= 4) break; // max 4 envíos automáticos adicionales
      if (!oferta.emailEmpresa) continue;

      const puedeEnviar = await canSendToCompany(opts.userId, oferta.emailEmpresa, 15, oferta.titulo);
      if (!puedeEnviar) continue;
      if (await motivoParaNoEnviar(oferta.emailEmpresa)) continue;

      const rateLimitOk = await checkRateLimit(opts.userId, opts.userPlan, oferta.emailEmpresa);
      if (!rateLimitOk.allowed) continue;

      // Calcular fecha: diasOffset días laborables desde ahora
      const fechaBase = new Date();
      fechaBase.setDate(fechaBase.getDate() + diasOffset);
      const fechaEnvio = getNextBusinessHour(fechaBase);
      const delayMs = Math.max(0, fechaEnvio.getTime() - Date.now());

      await addCVJob({
        userId: opts.userId,
        companyName: oferta.empresa,
        companyEmail: oferta.emailEmpresa,
        companyUrl: oferta.url || "",
        jobTitle: oferta.titulo || opts.jobTitle,
        priority: opts.priority ?? "normal",
        useAIPersonalization: opts.useAIPersonalization ?? true,
        scheduledFor: fechaEnvio.getTime(),
        userPlan: opts.userPlan,
        frecuencia: "cada4dias",
      }, delayMs, 10);

      programadas++;
      diasOffset += 4 + Math.floor(Math.random() * 2); // 4-5 días entre cada envío
    }

    console.log(`[AutoSend] Programados ${programadas} envíos adicionales para ${opts.userId}`);
  } catch (err) {
    console.warn("[AutoSend] No se pudieron programar envíos adicionales:", (err as Error).message);
  }
}

// ─── POST /api/cv-sender/send ─────────────────────────────────────────────────

export async function POST(request: NextRequest) {
  const sinVerificar = await correoSinVerificar(request);
  if (sinVerificar) return sinVerificar;
  try {
    // ── Verificar autenticación ───────────────────────────────────────────
    const authHeader = request.headers.get("Authorization");
    const syncSecret = request.headers.get("x-sync-secret");
    const internalUserId = request.headers.get("x-user-id");

    let userId: string;
    let userEmail: string | undefined;

    // 🔒 Ruta A: Llamada interna desde agente/cron (x-sync-secret + x-user-id)
    if (syncSecret && internalUserId && secretIguales(syncSecret, process.env.ADMIN_SECRET)) {
      userId = internalUserId;
      // Obtener email desde BD para el lookup de CV
      const supabaseAdminLookup = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!
      );
      const { data: profile } = await supabaseAdminLookup
        .from("profiles")
        .select("email")
        .eq("id", userId)
        .maybeSingle();
      userEmail = profile?.email;
    }
    // 🔒 Ruta B: Llamada de usuario normal (Bearer token JWT)
    else if (authHeader?.startsWith("Bearer ")) {
      const supabasePublico = createClient(
        process.env.NEXT_PUBLIC_SUPABASE_URL!,
        process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
      );
      const { data: { user }, error: authError } = await supabasePublico.auth.getUser(authHeader.slice(7));
      if (authError || !user) {
        return NextResponse.json({ error: "Sesión no válida" }, { status: 401 });
      }
      userId = user.id;
      userEmail = user.email;
    }
    else {
      return NextResponse.json({ error: "No autorizado" }, { status: 401 });
    }

    // ── Leer y validar el cuerpo de la petición ────────────────────────────
    const body = await request.json() as {
      companyUrl?: string;
      companyEmail?: string;
      companyName?: string;
      jobTitle?: string;
      priority?: "normal" | "prioritario";
      useAIPersonalization?: boolean;
      frecuencia?: "unico" | "cada4dias";
      strategy?: "ahora" | "optimo" | "personalizada";
      scheduledFor?: string; // ISO string cuando strategy="personalizada"
      cartaPersonalizada?: string;
      /** Sin oferta: a una empresa que no ha publicado nada (Enviar CV a empresas). */
      sinOferta?: boolean;
    };

    const { companyUrl, companyEmail, companyName, jobTitle, priority, useAIPersonalization, frecuencia, strategy, scheduledFor, cartaPersonalizada } = body;

    if (!companyEmail) {
      return NextResponse.json(
        { error: "El campo companyEmail es obligatorio" },
        { status: 400 }
      );
    }

    if (!companyName) {
      return NextResponse.json(
        { error: "El campo companyName es obligatorio" },
        { status: 400 }
      );
    }

    // Validación básica del email
    // Usamos una regex simple y segura para evitar ataques ReDoS
    const emailRegex = /^[^@\s]{1,64}@[^@\s]{1,253}$/;
    if (!emailRegex.test(companyEmail) || !companyEmail.includes(".")) {
      return NextResponse.json(
        { error: "El email de la empresa no tiene un formato válido" },
        { status: 400 }
      );
    }

    // Direcciones que se sabe que no van a llegar (ver lib/cv-sender/direccion-segura.ts)
    // Un portal de empleo no es quien contrata: ni por su correo ni por su nombre.
    const motivoPortal = motivoPortalDeEmpleo(companyEmail, companyName);
    if (motivoPortal) {
      return NextResponse.json({ error: motivoPortal }, { status: 400 });
    }
    const motivoNoEnviar = await motivoParaNoEnviar(companyEmail);
    if (motivoNoEnviar) {
      // correoNoSirve: la tarjeta cambia a «Inscribirme en la oferta» (22 dic 2026).
      return NextResponse.json({ error: motivoNoEnviar, correoNoSirve: true }, { status: 400 });
    }

    // ── Verificar que el usuario tiene CV ───────────────────────────
    const supabaseAdmin = createClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!
    );
    // Primero buscar PDF en Supabase Storage
    const { data: cvFiles } = await supabaseAdmin.storage
      .from("cvs")
      .list(userId, { limit: 1, search: "cv.pdf" });

    let tieneCV = cvFiles && cvFiles.length > 0;

    // LAS TABLAS DE CV NO ESTÁN EN SUPABASE. Están en la base de datos propia
    // (buscaycurra-db), que es de donde las lee el worker con `pg`. Aquí se
    // preguntaban a Supabase, donde `user_cvs` y `CV` devuelven un 404 seco, así
    // que las dos comprobaciones daban siempre "no tiene CV" y solo salvaba la
    // de Storage de arriba.
    //
    // El resultado era el peor posible: once de los veinticuatro usuarios tenían
    // su CV hecho en el editor y la aplicación les contestaba "Debes subir tu CV
    // antes de poder enviar candidaturas". No podían usar la función principal.
    // Y lo llamativo es que ese fallo ya se había arreglado una vez —el
    // comentario que había aquí lo contaba— pero contra la base equivocada, así
    // que el arreglo no tocaba nada.
    let baseCaida = false;
    if (!tieneCV) {
      try {
        const { getPool } = await import("@/lib/db");
        const pool = getPool();

        // El CV del editor de currículum, que es el que usa casi todo el mundo.
        const editor = await pool.query(
          "SELECT 1 FROM user_cvs WHERE user_id = $1 LIMIT 1",
          [userId]
        );
        tieneCV = editor.rows.length > 0;

        // Y el histórico de Prisma, por si alguien viene de la versión vieja.
        if (!tieneCV) {
          const legacy = await pool.query(
            'SELECT 1 FROM "CV" WHERE ("userId" = $1 OR email = $2) AND "isActive" = true LIMIT 1',
            [userId, userEmail ?? ""]
          );
          tieneCV = legacy.rows.length > 0;
        }
      } catch (err) {
        baseCaida = true;
        console.error("[API send] No se pudo comprobar el CV en la base propia:", (err as Error).message);
      }
    }

    // Si la base no respondió, se dice lo que pasa. Mandar "Debes subir tu CV" a
    // alguien que lo tiene subido es peor que un error: le hace perder el rato
    // buscando un problema suyo que no existe.
    if (!tieneCV && baseCaida) {
      return NextResponse.json(
        { error: "Ahora mismo no podemos comprobar tu CV. No es cosa tuya — vuelve a intentarlo en un minuto." },
        { status: 503 }
      );
    }

    if (!tieneCV) {
      return NextResponse.json(
        { error: "Debes subir tu CV antes de poder enviar candidaturas. Ve a tu perfil para subirlo." },
        { status: 400 }
      );
    }

    // ── Verificar límite de envíos del usuario ────────────────────────────
    const userPlan = await getUserPlan(userId);
    const rateLimitCheck = await checkRateLimit(userId, userPlan, companyEmail);

    if (!rateLimitCheck.allowed) {
      return NextResponse.json(
        {
          error: rateLimitCheck.reason,
          rateLimitInfo: {
            enviadosHoy: rateLimitCheck.enviadosHoy,
            limiteHoy: rateLimitCheck.limiteHoy,
            enviadosEsteMes: rateLimitCheck.enviadosEsteMes,
            limiteMes: rateLimitCheck.limiteMes,
            cvsRestantesHoy: 0,
          },
        },
        { status: 429 } // 429 = Too Many Requests
      );
    }

    // ── Calcular scheduledFor según estrategia ────────────────────────────
    // Default: "ahora" (1 min) en vez de "optimo". Los envíos no deben esperar a
    // la siguiente hora hábil si el usuario acaba de hacer clic en "Enviar CV".
    let scheduledForMs: number | undefined;
    if (!strategy || strategy === "ahora") {
      scheduledForMs = Date.now() + 60_000; // 1 min desde ahora
    } else if (strategy === "personalizada" && scheduledFor) {
      scheduledForMs = new Date(scheduledFor).getTime();
      if (scheduledForMs <= Date.now()) {
        return NextResponse.json(
          { error: "La fecha programada debe ser futura" },
          { status: 400 }
        );
      }
    }
    // strategy="optimo" → scheduledForMs = undefined → el scheduler decide

    // ── Programar el envío ────────────────────────────────────────────────
    const resultado = await scheduleCV(
      userId,
      {
        name: companyName,
        email: companyEmail,
        url: companyUrl ?? "",
        jobTitle,
        sinOferta: body.sinOferta === true || /^candidatura espont/i.test(jobTitle || ""),
        // La carta que vio y aprobó en la vista previa. Hasta el 26 nov 2026 se
        // recibía y se tiraba: la IA escribía otra distinta al enviar.
        cartaAprobada: typeof cartaPersonalizada === "string" && cartaPersonalizada.trim().length >= 40
          ? cartaPersonalizada.trim().slice(0, 4000) : undefined,
      },
      {
        priority: priority ?? "normal",
        useAIPersonalization: useAIPersonalization ?? true,
        frecuencia: frecuencia ?? "unico",
        scheduledFor: scheduledForMs,
      }
    );

    // Si scheduleCV devuelve un error
    if ("error" in resultado) {
      return NextResponse.json({ error: resultado.error }, { status: 400 });
    }

    // ── Si frecuencia = "cada4dias", buscar y programar empresas adicionales ──
    // Se lanza en background sin bloquear la respuesta al usuario
    if (frecuencia === "cada4dias") {
      void programarEmpresasAdicionales({
        userId,
        jobTitle: jobTitle || companyName, // usar nombre de empresa como fallback si no hay puesto
        companyEmail,
        priority,
        useAIPersonalization,
        userPlan,
      });
    }

    // ── Respuesta exitosa ─────────────────────────────────────────────────
    return NextResponse.json(
      {
        success: true,
        jobId: resultado.jobId,
        estimatedTime: resultado.scheduledFor.toISOString(),
        estimatedTimeFormatted: resultado.scheduledFor.toLocaleString("es-ES", {
          weekday: "long",
          year: "numeric",
          month: "long",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
          timeZone: "Europe/Madrid",
        }),
        positionInQueue: resultado.positionInQueue,
        estimatedWaitMinutes: resultado.estimatedWaitMinutes,
        rateLimitInfo: {
          enviadosHoy: rateLimitCheck.enviadosHoy,
          limiteHoy: rateLimitCheck.limiteHoy,
          cvsRestantesHoy: rateLimitCheck.cvsRestantesHoy === null ? null : rateLimitCheck.cvsRestantesHoy - 1,
          userPlan,
        },
      },
      { status: 201 } // 201 = Created
    );
  } catch (error) {
    console.error("[API send] Error inesperado:", (error as Error).message);
    return NextResponse.json(
      { error: "Error interno del servidor. Por favor, inténtalo de nuevo." },
      { status: 500 }
    );
  }
}
