/**
 * /api/push/send-alerts
 * Worker que busca alertas de empleo pendientes, encuentra nuevas ofertas
 * y envía notificaciones push + registra en Supabase.
 * Se llama desde crontab del VPS cada 3 horas.
 * Autenticación: Authorization: Bearer <ALERTS_SECRET>
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getPool } from "@/lib/db";
import { sendPush, type PushSub } from "@/lib/push-sender";
import { sendJobAlertEmail } from "@/lib/email/smtp-sender";
import { enlaceBaja } from "@/lib/alertas/baja";
import { get as cacheGet, set as cacheSet, del as cacheDel } from "@/lib/cache/redis-client";
import { cursoParaPuesto } from "@/lib/cursos/curso-para-puesto";
import { asegurarColumnaOficio } from "@/lib/onboarding/oficio";
import { fichasDePlaza } from "@/lib/cursos/plazas/emparejar";
import { buscarPlazas } from "@/lib/cursos/plazas/db";
import { patronesDelCv, regexDePatrones, exclusionesDelCv, puestosDelCv } from "@/lib/job-search/puestos-del-cv";
import { formasDelPuesto } from "@/lib/job-search/sinonimos-puesto";
import { consultaConMargen } from "@/lib/consulta-guardada";
import { ACCENT_FROM, ACCENT_TO, quitarTildesComoLaBase, formasDeCiudad } from "@/lib/job-search/ciudad-busqueda";

export const dynamic = "force-dynamic";

const ALERTS_SECRET = process.env.ALERTS_SECRET;

// Ciudad → provincia para búsqueda regional ampliada
const CIUDAD_PROVINCIA: Record<string, string> = {
  // Navarra
  "tudela": "navarra", "pamplona": "navarra", "calahorra": "la rioja",
  // La Rioja
  "logrono": "la rioja", "logroño": "la rioja",
  // Aragón
  "zaragoza": "zaragoza", "huesca": "huesca", "teruel": "teruel",
  // Pais Vasco
  "bilbao": "vizcaya", "san sebastian": "guipuzcoa", "donostia": "guipuzcoa", "vitoria": "alava",
  // Galicia
  "vigo": "pontevedra", "la coruna": "coruña", "santiago de compostela": "coruña", "ferrol": "coruña", "lugo": "lugo", "ourense": "ourense",
  // Andalucia
  "sevilla": "sevilla", "malaga": "malaga", "granada": "granada", "cordoba": "cordoba",
  "almeria": "almeria", "huelva": "huelva", "jaen": "jaen", "cadiz": "cadiz",
  // Castilla y Leon
  "valladolid": "valladolid", "salamanca": "salamanca", "burgos": "burgos",
  "leon": "leon", "zamora": "zamora", "palencia": "palencia", "segovia": "segovia",
  // Castilla La Mancha
  "toledo": "toledo", "albacete": "albacete", "ciudad real": "ciudad real", "guadalajara": "guadalajara", "cuenca": "cuenca",
  // Madrid (ciudades de la periferia)
  "getafe": "madrid", "mostoles": "madrid", "alcala de henares": "madrid",
  "leganes": "madrid", "fuenlabrada": "madrid", "alcorcon": "madrid", "coslada": "madrid",
  "parla": "madrid", "torrejon": "madrid", "aranjuez": "madrid",
  // Cataluña
  "barcelona": "cataluña", "hospitalet": "cataluña", "badalona": "cataluña",
  "terrassa": "cataluña", "sabadell": "cataluña", "tarragona": "tarragona",
  "lleida": "lleida", "girona": "girona",
  // Valencia
  "valencia": "valencia", "alicante": "alicante", "elche": "alicante",
  "castellon": "castellon", "castellón": "castellon",
  // Murcia
  "murcia": "murcia", "cartagena": "murcia", "lorca": "murcia",
  // Extremadura
  "badajoz": "badajoz", "caceres": "caceres", "merida": "badajoz",
  // Canarias
  "las palmas": "canarias", "santa cruz de tenerife": "canarias",
  // Baleares
  "palma": "baleares",
  // Asturias / Cantabria
  "gijon": "asturias", "oviedo": "asturias", "santander": "cantabria",
};

// Mapa inverso: provincia → [ciudades] para expansión geográfica
const PROVINCIA_CIUDADES: Record<string, string[]> = {};
for (const [ciudad, provincia] of Object.entries(CIUDAD_PROVINCIA)) {
  if (!PROVINCIA_CIUDADES[provincia]) PROVINCIA_CIUDADES[provincia] = [];
  PROVINCIA_CIUDADES[provincia].push(ciudad);
}

function getProvinciaExpansion(location: string): string | null {
  const norm = location.toLowerCase().trim().normalize("NFD").replace(/[̀-ͯ]/g, "");
  for (const [ciudad, provincia] of Object.entries(CIUDAD_PROVINCIA)) {
    if (norm === ciudad || norm.startsWith(ciudad + ",") || norm.startsWith(ciudad + " ")) {
      return provincia;
    }
  }
  return null;
}

/** 
 * Expansión inversa: provincia → LIKE patterns para ciudades
 * Cuando la location es una provincia ("navarra"), genera patrones para sus ciudades
 * porque el campo `province` casi nunca está poblado en la DB
 */
function getCiudadPatterns(location: string): string[] {
  const norm = location.toLowerCase().trim().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const patterns: string[] = [];
  
  // 1. Si es una provincia, añadir todas sus ciudades conocidas
  const ciudades = PROVINCIA_CIUDADES[norm];
  if (ciudades) {
    patterns.push(...ciudades);
  }
  
  // 2. Si es una ciudad, añadir la provincia + ciudades hermanas
  const provincia = CIUDAD_PROVINCIA[norm];
  if (provincia && PROVINCIA_CIUDADES[provincia]) {
    patterns.push(provincia);
    for (const c of PROVINCIA_CIUDADES[provincia]) {
      if (c !== norm) patterns.push(c); // ciudades hermanas
    }
  }
  
  return [...new Set(patterns)]; // dedup
}

// LA ZONA DE LA ALERTA, SIN TILDES Y POR EL ÍNDICE (19 dic 2026). Se comparaba
// LOWER(city) LIKE '%malaga%': la ciudad de la alerta iba sin tildes y la de la
// oferta con ellas ("Málaga"), así que Málaga, Gijón, Córdoba o Xàtiva (176 de
// 939 alertas) casi nunca casaban. Y con LOWER() la base no usa el índice
// trigram: cada consulta del inventario tardaba unos 11 s, la cortaba el límite
// de 15 s (53 cortes en una pasada) y salían 1-4 avisos de cada 100 alertas.
// Con la expresión del índice (idx_joblisting_city_unaccent_trgm), 1,2 s
// medido en producción. "Burriana, Castellón" se busca como Burriana.
const SIN_TILDES = (col: string) => `translate(${col}, '${ACCENT_FROM}', '${ACCENT_TO}')`;

function zonaDeLaAlerta(location: string): string[] {
  const ciudad = location.split(",")[0].trim() || location.trim();
  const vistas = new Set<string>();
  return [...formasDeCiudad(ciudad), ...getCiudadPatterns(ciudad).map(quitarTildesComoLaBase)]
    .filter((f) => { const k = f.toLowerCase(); if (!f || vistas.has(k)) return false; vistas.add(k); return true; })
    .map((f) => `%${f}%`);
}

/** Ciudad o provincia de la oferta en la zona ($n es la lista de zonaDeLaAlerta). */
const condicionZona = (n: number) =>
  `(${SIN_TILDES("city")} ILIKE ANY($${n}::text[]) OR ${SIN_TILDES("province")} ILIKE ANY($${n}::text[]))`;

const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL || "http://placeholder",
  process.env.SUPABASE_SERVICE_ROLE_KEY || "placeholder"
);

export async function GET(request: NextRequest) {
  // Auth del cron
  if (!ALERTS_SECRET) {
    return NextResponse.json({ error: "ALERTS_SECRET no configurada" }, { status: 503 });
  }
  const auth = request.headers.get("Authorization");
  if (auth !== `Bearer ${ALERTS_SECRET}`) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const pool = getPool();
  let procesadas = 0;
  // "enviadas" solo cuenta las notificaciones push del navegador. Durante
  // semanas el registro decía "procesadas 11, enviadas 0" cada 3 horas y parecía
  // roto, cuando en realidad llegaban 24-78 ofertas al día por la campanita y el
  // correo. Ahora se cuentan los tres canales por separado.
  let enviadas = 0;
  let avisosCampanita = 0;
  let correos = 0;

  try {
    // 1. Alertas pendientes: no enviadas nunca o hace más de 2h
    const alertasResult = await pool.query<{
      id: number; user_id: string; keyword: string; location: string; last_sent_at: Date | null;
    }>(
      `SELECT id, user_id, keyword, location, last_sent_at
       FROM job_alerts
       WHERE active = true
         -- "Semanal" se guardaba y se ignoraba: llegaba igual que la diaria
         -- (auditoría del 3 oct 2026).
         AND (last_sent_at IS NULL OR last_sent_at < NOW() - CASE WHEN frequency = 'weekly' THEN INTERVAL '7 days' ELSE INTERVAL '2 hours' END)
       ORDER BY last_sent_at ASC NULLS FIRST
       LIMIT 100`
    );

    // ── Batch fetch: push subscriptions + contacts for all users (fix N+1) ──
    const userIds = [...new Set(alertasResult.rows.map(a => a.user_id))];

    const subsMap = new Map<string, PushSub[]>();
    if (userIds.length > 0) {
      const allSubs = await pool.query<PushSub & { user_id: string }>(
        `SELECT user_id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ANY($1)`,
        [userIds]
      );
      for (const s of allSubs.rows) {
        if (!subsMap.has(s.user_id)) subsMap.set(s.user_id, []);
        subsMap.get(s.user_id)!.push(s);
      }
    }

    const contactsMap = new Map<string, {
      email: string | null; whatsapp_phone: string | null;
      whatsapp_alertas: boolean; full_name: string | null; oficio: string | null;
    }>();
    if (userIds.length > 0) {
      // La columna del oficio se crea sola (lib/onboarding/oficio.ts); sin
      // esto, la primera pasada tras el despliegue fallaría si aún no existe.
      await asegurarColumnaOficio(pool);
      const allContacts = await pool.query<{
        user_id: string; email: string | null; whatsapp_phone: string | null;
        whatsapp_alertas: boolean; full_name: string | null; oficio: string | null;
      }>(
        `SELECT user_id, email, whatsapp_phone, whatsapp_alertas, full_name, oficio
         FROM user_contacts WHERE user_id = ANY($1)`,
        [userIds]
      );
      for (const c of allContacts.rows) contactsMap.set(c.user_id, c);
    }

    // ── El curso que piden para su oficio, para mencionarlo en el correo ──
    // Casi todas las alertas no tienen palabra clave (se crean solo con la
    // ciudad), así que el oficio sale también del CV: el subtítulo
    // ("Camarero"). Y el texto entero del CV, para no recomendarle un curso
    // que ya tiene.
    const cvPorUsuario = new Map<string, { puesto: string; texto: string }>();
    if (userIds.length > 0) {
      try {
        const { rows } = await pool.query<{ user_id: string; puesto: string | null; texto: string | null }>(
          `SELECT DISTINCT ON (user_id) user_id, form_data->>'subtitulo' AS puesto, form_data::text AS texto
             FROM user_cvs WHERE user_id = ANY($1)
            ORDER BY user_id, updated_at DESC`,
          [userIds]
        );
        for (const r of rows) cvPorUsuario.set(r.user_id, { puesto: r.puesto ?? "", texto: r.texto ?? "" });
      } catch { /* sin CV, el correo sale igual sin la línea del curso */ }
    }
    const plazasPorFicha = new Map<string, number>();

    // LAS ALERTAS SIN PALABRA, POR EL CV (22 oct 2026). La bienvenida crea una
    // alerta con la ciudad y sin palabra, y llegaban todas las ofertas nuevas de
    // la ciudad: en Tudela y Pamplona, casi todo almacén. Alumnos de una charla
    // de Michel con CV de camarero o dependienta recibían "bastantes ofertas de
    // ese tipo". Ahora, sin palabra, se busca por los puestos del CV (como
    // "Ofertas para ti"); sin CV, por el oficio que dijo al registrarse; y sin
    // ninguno de los dos no se manda nada al azar.
    // "que": el puesto que se nombra en el aviso, para que diga por qué le llega.
    const puestoDeLaAlerta = (userId: string): { re: string; excluir: string | null; que: string } | null => {
      let cv: unknown = null;
      try { cv = JSON.parse(cvPorUsuario.get(userId)?.texto || "null"); } catch { /* CV ilegible: como sin CV */ }
      let patrones = patronesDelCv(cv);
      const oficio = contactsMap.get(userId)?.oficio?.trim();
      if (!patrones.length && oficio) { cv = { subtitulo: oficio }; patrones = patronesDelCv(cv); }
      return patrones.length ? { re: regexDePatrones(patrones), excluir: exclusionesDelCv(cv, patrones), que: puestosDelCv(cv)[0] || oficio || "" } : null;
    };

    // ── Batch fetch: JobListings for all alertas (fix N+1) ──
    // Build a single query: for each alerta, create keyword + geo conditions OR'd together
    const alertasEntries = alertasResult.rows.map(a => {
      const puesto = a.keyword.trim() ? null : puestoDeLaAlerta(a.user_id);
      return {
        alerta: a,
        // En los dos géneros: la alerta de "dependienta" no veía las de "Dependiente/a".
        kw: formasDelPuesto(a.keyword).map((f) => `%${f}%`),
        puesto,
        sinNada: !a.keyword.trim() && !puesto,
        zona: a.location?.trim() ? zonaDeLaAlerta(a.location) : [],
      };
    });

    const jobsMap = new Map<number, Array<{ id: string; title: string; company: string; city: string; sourceUrl: string }>>();
    if (alertasEntries.length > 0) {
      const batchParams: (string | Date | string[])[] = [];
      const batchClauses: string[] = [];
      const batchDesde = new Date(Date.now() - 3 * 3600 * 1000);
      let bpIdx = 1;

      for (const entry of alertasEntries) {
        const desde = entry.alerta.last_sent_at ?? batchDesde;
        let keywordClause: string;
        if (entry.puesto) {
          keywordClause = `(title ~* $${bpIdx}${entry.puesto.excluir ? ` AND title !~* $${bpIdx + 1}` : ""})`;
          batchParams.push(entry.puesto.re);
          bpIdx++;
          if (entry.puesto.excluir) { batchParams.push(entry.puesto.excluir); bpIdx++; }
        } else if (entry.sinNada) {
          keywordClause = "FALSE";
        } else {
          keywordClause = `(LOWER(title) LIKE ANY($${bpIdx}) OR LOWER(company) LIKE ANY($${bpIdx}) OR LOWER(description) LIKE ANY($${bpIdx}))`;
          batchParams.push(entry.kw);
          bpIdx++;
        }

        let geoParts = "";
        if (entry.zona.length) {
          geoParts = `AND ${condicionZona(bpIdx)}`;
          batchParams.push(entry.zona);
          bpIdx++;
        }

        batchClauses.push(
          `("createdAt" > $${bpIdx} AND ${keywordClause} ${geoParts})`
        );
        batchParams.push(desde);
        bpIdx++;
      }

      // Execute one UNION ALL query for all alertas
      const unionQuery = batchClauses.map((clause, i) =>
        `(SELECT id, title, company, city, "sourceUrl", ${i} as alerta_idx FROM "JobListing" WHERE "isActive" = true AND ("expiresAt" > NOW() OR "expiresAt" IS NULL) AND ${clause} LIMIT 3)`
      ).join(" UNION ALL ");

      try {
        // 45 s de margen (27 nov 2026): con los 15 s del pool se cortaba 8 veces al
        // día y entonces cada alerta lanzaba su propia consulta, que pesa más que
        // esta. Esto lo corre la tarea programada, no espera ninguna persona.
        const batchRows = await consultaConMargen<{ id: string; title: string; company: string; city: string; sourceUrl: string; alerta_idx: number }>(
          unionQuery,
          batchParams,
          45000
        );
        for (const row of batchRows) {
          const idx = row.alerta_idx;
          if (!jobsMap.has(idx)) jobsMap.set(idx, []);
          jobsMap.get(idx)!.push(row);
        }
      } catch (batchErr) {
        console.error("[send-alerts] Batch query failed, falling back to per-alerta:", (batchErr as Error).message);
      }
    }

    for (let alertaIdx = 0; alertaIdx < alertasResult.rows.length; alertaIdx++) {
      const alerta = alertasResult.rows[alertaIdx];
      procesadas++;

      // Use pre-fetched results from batch query
      let jobsResult = jobsMap.get(alertaIdx);
      let esInventario = false;

      // ── Fallback de INVENTARIO VIGENTE ──────────────────────────────────
      // El filtro "solo ofertas nuevas desde la última pasada" casi nunca
      // encontraba nada (ventana de 2-3h) mientras miles de ofertas ACTIVAS
      // que encajan con la alerta dormían en la BD. Si no hay nuevas y la
      // alerta lleva >24h sin recibir nada, se envían hasta 3 ofertas activas
      // del inventario que el usuario NO haya recibido antes (alert_sent_jobs).
      // Cadencia: máx. 1 aviso de inventario por alerta y día. Sin engaños:
      // el texto dice "ofertas activas", no "nuevas".
      const { puesto, sinNada } = alertasEntries[alertaIdx];
      if (!jobsResult || jobsResult.length === 0) {
        const hace24h = Date.now() - 24 * 3600 * 1000;
        const elegible = !sinNada && (!alerta.last_sent_at || alerta.last_sent_at.getTime() < hace24h);
        if (elegible) {
          try {
            const { kw } = alertasEntries[alertaIdx];
            const invParams: (string | string[])[] = [puesto ? puesto.re : kw, alerta.user_id];
            // Sin palabra, por los puestos de su CV; con palabra, como siempre.
            let invPuesto = "(LOWER(title) LIKE ANY($1) OR LOWER(description) LIKE ANY($1))";
            if (puesto) {
              invPuesto = "title ~* $1";
              if (puesto.excluir) { invParams.push(puesto.excluir); invPuesto += ` AND title !~* $${invParams.length}`; }
            }
            let invGeo = "";
            const { zona } = alertasEntries[alertaIdx];
            if (zona.length) {
              invParams.push(zona);
              invGeo = `AND ${condicionZona(invParams.length)}`;
            }
            const inv = await pool.query<{ id: string; title: string; company: string; city: string; sourceUrl: string }>(
              `SELECT id, title, company, city, "sourceUrl"
               FROM "JobListing"
               WHERE "isActive" = true
                 AND ("expiresAt" > NOW() OR "expiresAt" IS NULL)
                 AND ${invPuesto}
                 ${invGeo}
                 AND id NOT IN (SELECT job_id FROM alert_sent_jobs WHERE user_id = $2)
               ORDER BY "createdAt" DESC
               LIMIT 3`,
              invParams
            );
            if (inv.rows.length > 0) {
              jobsResult = inv.rows;
              esInventario = true;
            }
          } catch (invErr) {
            console.error("[send-alerts] Fallback inventario falló:", (invErr as Error).message);
          }
        }
      }

      if (!jobsResult || jobsResult.length === 0) {
        // Se marca last_sent_at aunque no se envíe nada, para no reintentar en
        // bucle. Se deja traza porque desde fuera esto era indistinguible de un
        // envío correcto: la alerta quedaba con fecha reciente en ambos casos.
        console.log(sinNada
          ? `[send-alerts] alerta ${alerta.id} sin palabra, sin CV y sin oficio: no se mandan ofertas al azar`
          : `[send-alerts] sin ofertas nuevas para "${alerta.keyword || "(según su CV)"}" en ${alerta.location || "cualquier sitio"} — no se envía nada`);
        await pool.query(`UPDATE job_alerts SET last_sent_at = NOW() WHERE id = $1`, [alerta.id]);
        continue;
      }

      const total = jobsResult.length;
      const ejemplo = jobsResult[0];
      // Sin palabra, el aviso dice de qué puesto de su CV son: "3 nuevas ofertas de camarero".
      const palabraAviso = alerta.keyword.trim() || puesto?.que || "";
      const deQue = !alerta.keyword.trim() && puesto?.que ? ` de ${puesto.que.toLowerCase()}` : "";
      const titulo = esInventario
        ? (deQue ? `${total} oferta${total > 1 ? "s" : ""} activa${total > 1 ? "s" : ""}${deQue}` : `${total} oferta${total > 1 ? "s" : ""} activa${total > 1 ? "s" : ""} que encaja${total > 1 ? "n" : ""} contigo`)
        : `${total} nueva${total > 1 ? "s" : ""} oferta${total > 1 ? "s" : ""}${deQue || " para ti"}`;
      const cuerpo = `${ejemplo.title} en ${ejemplo.company}${ejemplo.city ? ` · ${ejemplo.city}` : ""}`;

      // Registrar TODO lo enviado en la tabla de deduplicación (nuevas e inventario):
      // garantiza que ninguna oferta se repite jamás para el mismo usuario.
      try {
        for (const j of jobsResult) {
          await pool.query(
            `INSERT INTO alert_sent_jobs (user_id, job_id) VALUES ($1, $2)
             ON CONFLICT (user_id, job_id) DO NOTHING`,
            [alerta.user_id, j.id]
          );
        }
      } catch { /* la tabla puede no existir en entornos antiguos */ }

      // 3. Push notification (batched lookup)
      const userSubs = subsMap.get(alerta.user_id) || [];

      // URL directo a la oferta concreta si hay job_id, si no al buscador con la keyword
      const pushUrl = ejemplo.id
        ? `/app/ofertas/${encodeURIComponent(ejemplo.id)}`
        : `/app/buscar?q=${encodeURIComponent(palabraAviso)}${alerta.location ? `&ciudad=${encodeURIComponent(alerta.location)}` : ""}`;

      for (const sub of userSubs) {
        try {
          // En el móvil el aviso es de Guzzi y abre su chat, que enseña estas ofertas
          // («Mientras no estabas…», /api/gusi/novedades lee la campanita de abajo).
          await sendPush(sub, sub.endpoint.startsWith("fcm:")
            ? { title: `🐛 Guzzi: ${titulo}`, body: cuerpo, url: "/app/gusi" }
            : { title: titulo, body: cuerpo, url: pushUrl });
          enviadas++;
        } catch (pushErr) {
          const code = (pushErr as { statusCode?: number }).statusCode;
          const msg = (pushErr as Error).message || String(pushErr);
          // Suscripción expirada — eliminarla
          if (code === 410 || code === 404) {
            console.warn(`[send-alerts] Push sub expirada (${code}), eliminando: ${sub.endpoint.slice(0,60)}...`);
            await pool.query(`DELETE FROM push_subscriptions WHERE endpoint = $1`, [sub.endpoint]);
          } else {
            console.error(`[send-alerts] Push falló (${code || 'sin code'}): ${msg} | endpoint: ${sub.endpoint.slice(0,60)}...`);
          }
        }
      }

      // 4. Notificación en Supabase (campana) — no bloquea si falla
      try {
        const { error: errAviso } = await supabase.from("notificaciones").insert({
          user_id: alerta.user_id,
          tipo: "alerta_empleo",
          titulo,
          mensaje: cuerpo,
          datos: {
            keyword: palabraAviso,
            location: alerta.location,
            total: String(total),
            job_id: ejemplo.id,
            job_ids: jobsResult.map(j => j.id).join(","),
            job_url: ejemplo.sourceUrl || "",
          },
          leida: false,
        });
        if (!errAviso) avisosCampanita++;
      } catch { /* Supabase puede no estar disponible */ }

      // 4b. Email + WhatsApp de alerta (datos desde batch lookup)
      try {
        const contact = contactsMap.get(alerta.user_id);

        // Email: COMO MÁXIMO UNO POR PERSONA Y DÍA. Esto corre cada 3 horas y
        // mandaba un correo en cada pasada con ofertas nuevas, por cada alerta:
        // el 3 oct 2026 hubo personas con 7, 9 y 12 correos de alertas en un
        // día, cuando la bienvenida promete "un correo al día". Tantos correos
        // acaban marcados como spam y eso hunde la entrega de TODO el dominio,
        // también la de los CVs. La campanita sí avisa en cada pasada.
        const claveCorreo = `alerta-correo:${alerta.user_id}`;
        const yaTuvoCorreoHoy = !!(await cacheGet(claveCorreo).catch(() => null));
        if (contact?.email && !yaTuvoCorreoHoy) {
          await cacheSet(claveCorreo, "1", 20 * 3600).catch(() => false);

          // El curso que le piden, como mucho una vez cada 14 días por persona
          // y nunca si su CV ya lo menciona.
          let curso: { slug: string; nombre: string; obligatorio: boolean; puesto: string; plazas: number } | undefined;
          const claveCurso = `curso-en-alerta:${alerta.user_id}`;
          if (!(await cacheGet(claveCurso).catch(() => null))) {
            const cv = cvPorUsuario.get(alerta.user_id);
            // La palabra de la alerta manda; si no hay, el oficio que dijo al
            // registrarse; si tampoco, el subtítulo de su CV.
            const puesto = alerta.keyword?.trim() || contact?.oficio?.trim() || cv?.puesto?.trim() || "";
            const tipo = cursoParaPuesto(puesto);
            if (tipo && !(cv?.texto && fichasDePlaza(cv.texto).includes(tipo.slug))) {
              if (!plazasPorFicha.has(tipo.slug)) {
                plazasPorFicha.set(tipo.slug, await buscarPlazas({ ficha: tipo.slug, limite: 1 }).then(r => r.total).catch(() => 0));
              }
              curso = { slug: tipo.slug, nombre: tipo.nombre, obligatorio: tipo.obligatorioLegal, puesto, plazas: plazasPorFicha.get(tipo.slug) ?? 0 };
            }
          }

          const salio = await sendJobAlertEmail({
            userEmail: contact.email,
            keyword: palabraAviso,
            location: alerta.location || undefined,
            total,
            ejemploTitle: ejemplo.title,
            ejemploCompany: ejemplo.company,
            ejemploCity: ejemplo.city || undefined,
            esInventario,
            bajaUrl: enlaceBaja(alerta.user_id),
            curso,
          });
          if (salio) correos++;
          if (salio && curso) await cacheSet(claveCurso, curso.slug, 14 * 86400).catch(() => false);
          // Si no salió (aplazado para no llegar al tope diario, o un fallo),
          // se suelta la marca para que lo intente la siguiente pasada.
          else await cacheDel(claveCorreo).catch(() => false);
        }

        // WhatsApp: DESACTIVADO por coste (decisión del 6 ago 2026).
        //
        // Meta cobra las alertas de empleo como mensajes de marketing: 0,0509 €
        // cada una en España. Una alerta diaria por usuario son 1,53 €/mes,
        // más de la mitad de lo que cuesta el plan Esencial (2,99 €), y pérdida
        // pura en los usuarios del plan gratuito. El email por Resend cubre lo
        // mismo con 3.000 envíos al mes gratis.
        //
        // El código se conserva entero y funcionando: para volver a activarlo
        // basta con poner WHATSAPP_ALERTAS=on en el entorno, sin tocar nada más
        // (y liquidar el saldo pendiente en el billing hub de Meta).
        const whatsappActivo = process.env.WHATSAPP_ALERTAS === "on";
        if (whatsappActivo && contact?.whatsapp_alertas && contact?.whatsapp_phone) {
          const { enviarAlertaWhatsApp } = await import("@/lib/whatsapp/sender");
          const result = await enviarAlertaWhatsApp(contact.whatsapp_phone, {
            nombre: contact.full_name?.split(" ")[0] || "Candidato",
            puesto: ejemplo.title,
            ciudad: ejemplo.city || alerta.location || "España",
            url: ejemplo.id
              ? `https://buscaycurra.es/app/ofertas/${encodeURIComponent(ejemplo.id)}`
              : undefined,
            keyword: alerta.keyword,
          });
          // Se registran TAMBIÉN los envíos correctos. Antes solo se anotaban
          // los fallos, así que unos logs vacíos podían significar dos cosas
          // opuestas —que todo iba bien o que este bloque no llegaba a
          // ejecutarse— y no había forma de distinguirlas.
          if (result.success) {
            console.log(`[send-alerts] WhatsApp enviado a ...${contact.whatsapp_phone.slice(-4)} (id ${result.messageId}) · ${ejemplo.title}`);
          } else {
            console.error(`[send-alerts] WhatsApp FALLÓ a ...${contact.whatsapp_phone.slice(-4)}:`, result.error);
          }
        } else if (!whatsappActivo && contact?.whatsapp_alertas && contact?.whatsapp_phone) {
          // El usuario lo tiene activado en su perfil, pero el canal está
          // apagado a nivel de sistema. Se anota una sola vez por alerta para
          // que quede claro que no es un fallo, sino la decisión de coste.
          console.log(`[send-alerts] WhatsApp desactivado por coste — ...${contact.whatsapp_phone.slice(-4)} recibe solo el email`);
        }
      } catch (emailErr) {
        console.error("[send-alerts] Error enviando email/whatsapp:", (emailErr as Error).message);
      }

      // 5. Actualizar last_sent_at
      await pool.query(`UPDATE job_alerts SET last_sent_at = NOW() WHERE id = $1`, [alerta.id]);
    }

    return NextResponse.json({ ok: true, procesadas, enviadas, avisosCampanita, correos });
  } catch (error) {
    console.error("[send-alerts] Error:", (error as Error).message);
    return NextResponse.json({ error: 'Error en alertas' }, { status: 500 });
  }
}
