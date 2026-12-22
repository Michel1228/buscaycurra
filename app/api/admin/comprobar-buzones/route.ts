/**
 * POST /api/admin/comprobar-buzones?n=10 — Confirma por adelantado los correos genéricos.
 * La llama el servidor cada 10 minutos (scripts/vps/comprobar-buzones.sh).
 *
 * POR QUÉ (22 dic 2026). Un info@ o un empleo@ adivinado no se ofrece hasta saber que
 * existe (lib/job-search/correo-enviable.ts). Se preguntaba al pulsar «Enviar CV»: tarde.
 * Aquí se pregunta antes, empezando por los que llevan más ofertas de España, y si el
 * servidor de la empresa lo confirma, sus ofertas pasan solas a tener «Enviar CV».
 *
 * DESPACIO A PROPÓSITO: de uno en uno y pocos por pasada. El 22 dic, 30 preguntas en 20
 * segundos hicieron que el proveedor cortara el puerto de correo del servidor media hora.
 */
import { NextRequest, NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { secretIguales } from "@/lib/secret-compare";
import { comprobarBuzonSinCache } from "@/lib/cv-sender/buzon-existe";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

export async function POST(req: NextRequest) {
  if (!secretIguales(req.headers.get("x-sync-secret"), process.env.ADMIN_SECRET)) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }
  const n = Math.min(12, Math.max(1, Number(req.nextUrl.searchParams.get("n")) || 10));
  const pool = getPool();
  // Los que no contestan claro se vuelven a preguntar a los 14 días; un «no se sabe»
  // puede ser un corte nuestro, así que ese a los 3.
  const { rows } = await pool.query<{ email: string }>(
    `SELECT c.email FROM correo_estado c LEFT JOIN correo_buzon b ON b.email = c.email
      WHERE c.motivo = 'dudoso'
        AND (b.email IS NULL OR b.comprobado_en < now() - CASE b.resultado WHEN 'no-se-sabe' THEN interval '3 days' ELSE interval '14 days' END)
      GROUP BY c.email ORDER BY sum(c.ofertas) FILTER (WHERE c.pais = 'es') DESC NULLS LAST, sum(c.ofertas) DESC LIMIT $1`,
    [n]
  );
  const cuenta: Record<string, number> = {};
  const limite = Date.now() + 90_000;
  for (const { email } of rows) {
    if (Date.now() > limite) break;
    const r = await comprobarBuzonSinCache(email);
    cuenta[r] = (cuenta[r] || 0) + 1;
    await pool.query(
      `INSERT INTO correo_buzon (email, resultado) VALUES ($1, $2)
       ON CONFLICT (email) DO UPDATE SET resultado = EXCLUDED.resultado, comprobado_en = now()`, [email, r]);
    if (r === "existe" || r === "no-existe") {
      await pool.query(`UPDATE correo_estado SET enviable = $2, motivo = $3, actualizado_en = now() WHERE email = $1 AND motivo = 'dudoso'`,
        [email, r === "existe", r === "existe" ? "buzon" : "no_existe"]);
    }
    // Tres seguidas sin respuesta clara al empezar: el puerto está cortado. No se insiste.
    if (cuenta["no-se-sabe"] === 3 && Object.keys(cuenta).length === 1) break;
  }
  return NextResponse.json({ mirados: Object.values(cuenta).reduce((a, b) => a + b, 0), ...cuenta });
}
