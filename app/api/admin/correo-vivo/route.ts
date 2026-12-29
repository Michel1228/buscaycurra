/**
 * POST /api/admin/correo-vivo — ¿Puede salir correo? Y si no, avisar SIN correo.
 *
 * POR QUÉ (29 dic 2026). Se borró del DNS el registro que firma nuestros
 * correos y Resend los rechazó todos durante 18 horas: 18 registros sin su
 * enlace, 150 avisos y las alertas. El centinela lo vio a las 07:30, pero avisa
 * por correo, que era justo lo que no salía.
 *
 * Mira en Resend si el dominio sigue verificado. Si no, lo dice en la campana y
 * en el móvil de las cuentas de administración, como mucho cada 6 horas.
 * Lo llama el crontab cada hora (scripts/vps/correo-vivo.sh).
 * ?probar=caido hace como si estuviera caído y dice a cuántos avisaría, sin avisar.
 */
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { secretIguales } from "@/lib/secret-compare";
import { incrementar } from "@/lib/cache/redis-client";
import { getPool } from "@/lib/db";
import { sendPush, type PushSub } from "@/lib/push-sender";

export const dynamic = "force-dynamic";

const DOMINIO = "buscaycurra.es";
const SEIS_HORAS = 6 * 3600;

/** null si Resend no contesta: no saberlo no es estar caído. */
async function estadoDelDominio(): Promise<string | null> {
  try {
    const r = await fetch("https://api.resend.com/domains", {
      headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}` },
      signal: AbortSignal.timeout(15000),
      cache: "no-store",
    });
    if (!r.ok) return null;
    const { data } = await r.json() as { data?: Array<{ name: string; status: string }> };
    return data?.find((d) => d.name === DOMINIO)?.status ?? "no está en Resend";
  } catch {
    return null;
  }
}

export async function POST(req: NextRequest) {
  if (!secretIguales(req.headers.get("x-sync-secret"), process.env.ADMIN_SECRET)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const probar = new URL(req.url).searchParams.get("probar") === "caido";
  const estado = probar ? "failed" : await estadoDelDominio();
  if (estado === null) return NextResponse.json({ ok: true, estado: "Resend no contesta" });
  // "pending" sale mientras Resend vuelve a comprobarlo: no es una caída.
  if (estado === "verified" || estado === "pending") return NextResponse.json({ ok: true, estado });

  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
  const correos = new Set((process.env.ADMIN_EMAILS || process.env.NEXT_PUBLIC_ADMIN_EMAIL || "")
    .split(",").map((e) => e.trim().toLowerCase()).filter(Boolean));
  const ids: string[] = [];
  for (let pagina = 1; pagina <= 50; pagina++) {
    const { data, error } = await admin.auth.admin.listUsers({ page: pagina, perPage: 1000 });
    if (error) return NextResponse.json({ error: error.message }, { status: 500 });
    ids.push(...data.users.filter((u) => correos.has((u.email || "").toLowerCase())).map((u) => u.id));
    if (data.users.length < 1000) break;
  }
  const { rows: moviles } = await getPool().query<PushSub>(
    `SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ANY($1)`, [ids]);
  if (probar) return NextResponse.json({ ok: false, estado, probar: true, cuentas: ids.length, moviles: moviles.length });

  if ((await incrementar("correo-vivo:avisado", SEIS_HORAS)) > 1) {
    return NextResponse.json({ ok: false, estado, avisado: "ya estaba avisado" });
  }
  const titulo = "No están saliendo los correos";
  const mensaje = `Resend da el dominio ${DOMINIO} por "${estado}". Hay que mirar el registro resend._domainkey en el DNS de Hostinger.`;
  const { error } = await admin.from("notificaciones").insert(ids.map((id) => ({
    user_id: id, tipo: "sistema", titulo, mensaje, datos: { url: "/admin/metricas" },
  })));
  let enMoviles = 0;
  for (const m of moviles) {
    try { await sendPush(m, { title: titulo, body: mensaje, url: "/admin/metricas" }); enMoviles++; } catch { /* ese teléfono ya no está */ }
  }
  return NextResponse.json({ ok: false, estado, campanas: error ? 0 : ids.length, moviles: enMoviles, ...(error ? { error: error.message } : {}) });
}
