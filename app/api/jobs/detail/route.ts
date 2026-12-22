/**
 * /api/jobs/detail — Detalle de una oferta por ID
 * GET: ?id=jobId
 */

import { NextRequest, NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { empresaVisible } from "@/lib/job-search/empresa-visible";
import { correoParaElCv, enviableSql } from "@/lib/job-search/correo-enviable";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");

  if (!id) {
    return NextResponse.json({ error: "id requerido" }, { status: 400 });
  }

  try {
    const pool = getPool();
    const result = await pool.query(
      `SELECT id, title, company, city, province, salary, description, "sourceUrl", "sourceName", "scrapedAt",
              "contactEmail", "contactEmailConfianza", country, ${enviableSql()} AS enviable
       FROM "JobListing" WHERE id = $1 LIMIT 1`,
      [id]
    );

    if (result.rows.length === 0) {
      return NextResponse.json({ notFound: true, oferta: null });
    }

    const j = result.rows[0];
    const correo = correoParaElCv({ correo: j.contactEmail, empresa: j.company, pais: j.country, confianza: j.contactEmailConfianza, enviable: j.enviable });
    return NextResponse.json({
      oferta: {
        id: j.id,
        titulo: j.title,
        empresa: empresaVisible(j.company),
        ubicacion: j.city || j.province || "España",
        salario: j.salary || "Ver en oferta",
        descripcion: j.description || "",
        fuente: j.sourceName || "BuscayCurra",
        url: j.sourceUrl || "#",
        // El correo de la empresa, con la misma comprobación que la búsqueda
        // (20 dic 2026). Sin él, la tarjeta de Guardados creía que no había
        // correo y, desde que sin correo se va directo a la oferta, no dejaba
        // enviar el CV a ninguna guardada.
        ...(correo ? { emailEmpresa: correo, emailConfianza: (j.contactEmailConfianza as string) || undefined } : {}),
        // Sin match: aqui no hay CV con que compararla. Antes iba un 85 fijo y
        // todas las guardadas salian con un 85% de compatibilidad inventado.
      },
    });
  } catch (error) {
    console.error("[jobs/detail] Error:", (error as Error).message);
    return NextResponse.json({ error: "Error al obtener oferta" }, { status: 500 });
  }
}
