/**
 * /api/gusi/llamada — Llamar a Guzzi: pase para hablar con él en tiempo real (18 dic 2026).
 *
 * GET  → { activo, minutos, plan }: si le sale el botón de llamar y cuántos minutos le quedan este mes.
 * POST { accion: "empezar" } → { id, pase, url, setup, segundos }: un pase de Gemini Live de UN
 *      uso, para empezar en 1 minuto y que dura lo que le queda (como mucho una sesión, 15 min).
 *      Lleva fijada la configuración de lib/guzzi/llamada.ts: el navegador no puede cambiarla.
 *      La clave no sale del servidor. Los segundos se apartan al empezar (lib/guzzi/minutos-llamada).
 * POST { accion: "colgar", id } → { usados }: devuelve lo que no se habló.
 *
 * La voz va del navegador a Google directo: no pasa por aquí ni se guarda.
 *
 * INTERRUPTOR. Apagado salvo GUZZI_LLAMADA=1, y solo para la lista GUZZI_LLAMADA_PILOTO
 * (correos o ids, «*» = todos) y ADMIN_EMAILS. Los de ADMIN_EMAILS tienen los minutos de
 * Pro aunque su cuenta sea gratis, para probarla. Usa GEMINI_API_KEY_VOZ: sin ella no hay
 * llamada. Con personas de verdad tiene que ser una clave de pago (la gratuita deja a
 * Google usar lo que se dice). Vuelta atrás: quitar la variable y reiniciar.
 * Tope anti-abuso: 12 llamadas al día. Quien avisa de que cuelga y sigue hablando
 * puede pasarse de minutos como mucho hasta ese tope. Solo cuentan los intentos que
 * reciben pase, y los admins no tienen tope: el 19 dic las pruebas gastaron los 12 de
 * Michel y su llamada se cerraba con «Vas demasiado rápido».
 */
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getUsuario, correoSinVerificar, type AuthUser } from "@/lib/auth-server";
import { checkUserRateLimit, devolverIntento } from "@/lib/rate-limit-user";
import { planEfectivoDeUsuario, type PlanTier } from "@/lib/plan-limits";
import { configuracionLlamada, MINUTOS_LLAMADA, MINUTOS_SESION, TOPE_GRATIS_DIA, URL_VOZ } from "@/lib/guzzi/llamada";
import { apartar, cabeEnCupoGratis, devolver, segundosQueQuedan } from "@/lib/guzzi/minutos-llamada";
import { perfilParaGuzzi } from "@/lib/guzzi/perfil-usuario";

export const dynamic = "force-dynamic";

const lista = (v?: string) => (v || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
const NO_AHORA = "Ahora no se puede llamar a Guzzi. Prueba en un rato o escríbele.";
const LLAMADAS_DIA = 12;
const TOPE_DIA = `Hoy ya has llamado ${LLAMADAS_DIA} veces a Guzzi, que es el máximo por día. Mañana puedes volver a llamarle; mientras, escríbele aquí y te contesta igual.`;

const esAdmin = (u: AuthUser) => !!u.email && lista(process.env.ADMIN_EMAILS).includes(u.email.toLowerCase());

function llamadaActiva(u: AuthUser): boolean {
  if (process.env.GUZZI_LLAMADA !== "1" || !process.env.GEMINI_API_KEY_VOZ) return false;
  const piloto = lista(process.env.GUZZI_LLAMADA_PILOTO);
  const email = (u.email || "").toLowerCase();
  return piloto.includes("*") || piloto.includes(u.id.toLowerCase()) || (!!email && piloto.includes(email)) || esAdmin(u);
}

async function minutosDelPlan(u: AuthUser): Promise<{ plan: string; minutos: number }> {
  const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const plan = await planEfectivoDeUsuario(sb, u.id);
  const minutos = MINUTOS_LLAMADA[plan as PlanTier] ?? 0;
  return { plan, minutos: esAdmin(u) ? Math.max(minutos, MINUTOS_LLAMADA.pro) : minutos };
}

export async function GET(req: NextRequest) {
  const u = await getUsuario(req);
  if (!u || !llamadaActiva(u)) return NextResponse.json({ activo: false });
  const { plan, minutos } = await minutosDelPlan(u);
  const quedan = minutos > 0 ? await segundosQueQuedan(u.id, minutos) : 0;
  return NextResponse.json({ activo: true, plan, minutos: Math.floor((quedan ?? 0) / 60) });
}

export async function POST(req: NextRequest) {
  const sinVerificar = await correoSinVerificar(req);
  if (sinVerificar) return sinVerificar;
  const u = await getUsuario(req);
  if (!u) return NextResponse.json({ error: "Tu sesión ha caducado. Vuelve a entrar." }, { status: 401 });
  if (!llamadaActiva(u)) return NextResponse.json({ error: "No disponible" }, { status: 404 });
  const cuerpo = await req.json().catch(() => ({})) as { accion?: string; id?: string };

  if (cuerpo.accion === "colgar") {
    const usados = await devolver(u.id, String(cuerpo.id || ""));
    return NextResponse.json({ usados });
  }
  if (cuerpo.accion !== "empezar") return NextResponse.json({ error: "Petición no válida" }, { status: 400 });

  const { plan, minutos } = await minutosDelPlan(u);
  const deGratis = plan === "free" && !esAdmin(u);
  if (minutos <= 0) {
    return NextResponse.json({ error: "Llamar a Guzzi es del plan Esencial.", ventajas: "llamada" }, { status: 402 });
  }
  const quedan = await segundosQueQuedan(u.id, minutos);
  if (quedan === null) return NextResponse.json({ error: NO_AHORA }, { status: 503 });
  if (quedan < 30) {
    if (deGratis) return NextResponse.json({ error: "Ya has hecho tu llamada de prueba de este mes.", ventajas: "llamada" }, { status: 402 });
    return NextResponse.json({ error: `Ya has hablado tus ${minutos} minutos de este mes con Guzzi. El día 1 se recargan; mientras, escríbele.` }, { status: 402 });
  }
  const conTope = !esAdmin(u);
  if (conTope && !(await checkUserRateLimit("llamada-guzzi", u.id, LLAMADAS_DIA, 86400))) {
    console.log(`[llamada-guzzi] tope del día ${u.id.slice(0, 8)}`);
    return NextResponse.json({ error: TOPE_DIA }, { status: 429 });
  }
  // Si al final no hay pase, el intento no cuenta.
  const sinPase = async (error: string, status: number) => {
    console.log(`[llamada-guzzi] sin pase ${u.id.slice(0, 8)} ${status}`);
    if (conTope) await devolverIntento("llamada-guzzi", u.id);
    return NextResponse.json({ error }, { status });
  };

  const segundos = Math.min(MINUTOS_SESION * 60, quedan);
  if (deGratis && !(await cabeEnCupoGratis(segundos, TOPE_GRATIS_DIA))) {
    return sinPase("Hoy ya no quedan llamadas de prueba. Vuelve mañana o escríbele a Guzzi.", 503);
  }
  const id = await apartar(u.id, segundos);
  if (!id) return sinPase(NO_AHORA, 503);
  const ahora = Date.now();
  // Guzzi conoce a quien llama: su CV y su actividad (lib/guzzi/perfil-usuario). Si falla, llama igual.
  const perfil = await perfilParaGuzzi(u.id).catch(() => null);
  const setup = configuracionLlamada(perfil?.texto || "", perfil?.nombre || "");
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
      method: "POST",
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY_VOZ as string, "Content-Type": "application/json" },
      body: JSON.stringify({
        uses: 1,
        // Un minuto de margen para conectar: lo que se habla lo corta el navegador a los `segundos`.
        expireTime: new Date(ahora + (segundos + 60) * 1000).toISOString(),
        newSessionExpireTime: new Date(ahora + 60_000).toISOString(),
        bidiGenerateContentSetup: setup,
      }),
    });
    const j = await r.json().catch(() => ({})) as { name?: string; error?: { message?: string } };
    if (!r.ok || !j.name) {
      console.error("[llamada-guzzi] pase HTTP", r.status, String(j.error?.message || "").slice(0, 200));
      await devolver(u.id, id);
      return sinPase(NO_AHORA, 503);
    }
    console.log(`[llamada-guzzi] empieza ${u.id.slice(0, 8)} plan=${plan} segundos=${segundos}`);
    return NextResponse.json({ id, pase: j.name, url: URL_VOZ, setup, segundos });
  } catch (e) {
    console.error("[llamada-guzzi] pase:", (e as Error).message);
    await devolver(u.id, id);
    return sinPase(NO_AHORA, 503);
  }
}
