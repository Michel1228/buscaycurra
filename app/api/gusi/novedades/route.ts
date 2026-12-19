/**
 * GET /api/gusi/novedades — Lo nuevo que Guzzi le cuenta al abrir el chat (19 dic 2026).
 *
 * Michel: «si ha llegado una oferta nueva, que te la mande». Las alertas ya avisan por la
 * campanita y el correo, pero la campanita casi no se mira (en 7 días, 90 leídas de 1.641) y
 * en el móvil no llegan notificaciones. Ahora, al abrir el chat, Guzzi le enseña las ofertas
 * de sus alertas que aún no ha visto, con sus tarjetas para mandar el CV.
 *
 * Devuelve { ids, jobs, puestos }: `ids` son los avisos de la campanita que se enseñan. El
 * chat los marca como leídos con PATCH /api/notifications, igual que la campanita, así que
 * no se repiten. Solo las ofertas que siguen activas. Solo mira: no escribe nada.
 */
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getPool } from "@/lib/db";
import { getUserId } from "@/lib/auth-server";
import { empresaVisible } from "@/lib/job-search/empresa-visible";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const userId = await getUserId(req);
  if (!userId) return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const hace14 = new Date(Date.now() - 14 * 86400_000).toISOString();
    const { data: avisos } = await sb.from("notificaciones")
      .select("id, datos, created_at")
      .eq("user_id", userId).eq("tipo", "alerta_empleo").eq("leida", false)
      .gte("created_at", hace14)
      .order("created_at", { ascending: false })
      .limit(10);
    const lista = (avisos || []) as Array<{ id: string; datos: Record<string, unknown> | null }>;
    if (!lista.length) return NextResponse.json({ ids: [], jobs: [], puestos: [] });

    const jobIds = [...new Set(lista.flatMap((a) => String(a.datos?.job_ids || a.datos?.job_id || "").split(",").map((s) => s.trim()).filter(Boolean)))].slice(0, 30);
    const puestos = [...new Set(lista.map((a) => String(a.datos?.keyword || "").trim()).filter(Boolean))].slice(0, 3);
    const { rows } = jobIds.length
      ? await getPool().query<{ id: string; title: string; company: string | null; city: string | null; province: string | null; salary: string | null; sourceName: string | null; sourceUrl: string | null }>(
        `SELECT id, title, company, city, province, salary, "sourceName", "sourceUrl" FROM "JobListing"
          WHERE id = ANY($1) AND "isActive" AND ("expiresAt" > NOW() OR "expiresAt" IS NULL)
          ORDER BY "createdAt" DESC NULLS LAST LIMIT 6`, [jobIds])
      : { rows: [] };
    const jobs = rows.map((j) => ({
      id: `db-${j.id}`, titulo: j.title, empresa: empresaVisible(j.company), ubicacion: j.city || j.province || "",
      salario: j.salary || "Ver en oferta", fuente: j.sourceName || "BuscayCurra", url: j.sourceUrl || "", match: 0,
    }));
    return NextResponse.json({ ids: lista.map((a) => a.id), jobs, puestos });
  } catch (e) {
    console.error("[gusi/novedades]", (e as Error).message);
    return NextResponse.json({ ids: [], jobs: [], puestos: [] });
  }
}
