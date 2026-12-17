/**
 * /api/empresas/voz/sesion — Pase temporal para hablar con Guzzi por voz (fase 0, 17 dic 2026).
 *
 * GET  → { activo }: si a quien mira le sale el botón de hablar.
 * POST → { pase, url, minutos }: un pase de Gemini Live de UN uso, para empezar en
 *        1 minuto y que dura lo que una sesión de audio (15 min). Lleva fijada la
 *        configuración de lib/empresas/voz.ts (modelo, instrucciones, herramienta):
 *        el navegador no puede cambiarla. La clave no sale del servidor.
 *
 * La voz va del navegador a Google directo: no pasa por aquí ni se guarda.
 *
 * INTERRUPTOR. Apagado salvo GUZZI_EMPRESAS_MVP=1 y GUZZI_EMPRESAS_VOZ=1, y solo
 * para la lista GUZZI_EMPRESAS_PILOTO (correos o ids, «*» = todos) y ADMIN_EMAILS.
 * Usa GEMINI_API_KEY_VOZ: sin ella no hay voz. Para el piloto con empresas de
 * verdad tiene que ser una clave de pago (la gratuita deja a Google usar lo que
 * se dice para mejorar sus productos). Vuelta atrás: quitar la variable y reiniciar.
 * Pendiente para el piloto: el tope de minutos al mes del Plan Empresa.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUsuario, correoSinVerificar, type AuthUser } from "@/lib/auth-server";
import { checkUserRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit-user";
import { configuracionVoz, MINUTOS_SESION, URL_VOZ } from "@/lib/empresas/voz";

export const dynamic = "force-dynamic";

const lista = (v?: string) => (v || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

function vozActiva(u: AuthUser): boolean {
  if (process.env.GUZZI_EMPRESAS_MVP !== "1" || process.env.GUZZI_EMPRESAS_VOZ !== "1" || !process.env.GEMINI_API_KEY_VOZ) return false;
  const piloto = lista(process.env.GUZZI_EMPRESAS_PILOTO);
  const email = (u.email || "").toLowerCase();
  return piloto.includes("*") || piloto.includes(u.id.toLowerCase()) || (!!email && piloto.includes(email))
    || (!!email && lista(process.env.ADMIN_EMAILS).includes(email));
}

export async function GET(req: NextRequest) {
  const u = await getUsuario(req);
  return NextResponse.json({ activo: !!u && vozActiva(u) });
}

export async function POST(req: NextRequest) {
  const sinVerificar = await correoSinVerificar(req);
  if (sinVerificar) return sinVerificar;
  const u = await getUsuario(req);
  if (!u) return NextResponse.json({ error: "Tu sesión ha caducado. Vuelve a entrar." }, { status: 401 });
  if (!vozActiva(u)) return NextResponse.json({ error: "No disponible" }, { status: 404 });
  if (!(await checkUserRateLimit("voz-empresa", u.id, 8, 3600))) return NextResponse.json({ error: RATE_LIMIT_MESSAGE }, { status: 429 });

  const ahora = Date.now();
  try {
    const r = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", {
      method: "POST",
      headers: { "x-goog-api-key": process.env.GEMINI_API_KEY_VOZ as string, "Content-Type": "application/json" },
      body: JSON.stringify({
        uses: 1,
        expireTime: new Date(ahora + (MINUTOS_SESION + 1) * 60_000).toISOString(),
        newSessionExpireTime: new Date(ahora + 60_000).toISOString(),
        bidiGenerateContentSetup: configuracionVoz(),
      }),
    });
    const j = await r.json().catch(() => ({})) as { name?: string; error?: { message?: string } };
    if (!r.ok || !j.name) {
      console.error("[voz-empresa] pase HTTP", r.status, String(j.error?.message || "").slice(0, 200));
      return NextResponse.json({ error: "Guzzi no puede hablar ahora. Prueba otra vez o escríbeselo." }, { status: 503 });
    }
    return NextResponse.json({ pase: j.name, url: URL_VOZ, minutos: MINUTOS_SESION });
  } catch (e) {
    console.error("[voz-empresa] pase:", (e as Error).message);
    return NextResponse.json({ error: "Guzzi no puede hablar ahora. Prueba otra vez o escríbeselo." }, { status: 503 });
  }
}
