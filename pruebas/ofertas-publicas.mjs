// OFERTAS DE LOS SERVICIOS PÚBLICOS DE EMPLEO — las pruebas del banco (19 dic 2026).
//
// El 19 dic a las 07:15 UTC la sincronización de Feina Activa se cortó a medias: una oferta
// tardó más de 15 s en guardarse (la base iba cargada: a la vez corría otra sincronización)
// y la base canceló la orden («statement timeout»). Se quedaron 3.206 sin actualizar.
//
// Aquí se reproduce eso en la base de PRUEBAS: se bloquea una oferta de Lanbide mientras se
// sincroniza y, cuando el guardado se queda esperando, se cancela su orden (la base de pruebas
// va por el «pooler» de Supabase, que no aplica los 15 s; la cancelación da el mismo error,
// código 57014). La sincronización tiene que reintentarla y acabar bien, sin dejar ofertas atrás.
import path from "node:path";
import { createRequire } from "node:module";
import { WEB, cred } from "./web-pruebas.mjs";

const req = createRequire(path.join(process.cwd(), "package.json"));
const { Client } = req("pg");

async function sincronizar(fuente, secreto) {
  const r = await fetch(`${WEB}/api/jobs/sync-ofertas-publicas?fuente=${fuente}`, {
    method: "POST", headers: { "x-sync-secret": secreto }, signal: AbortSignal.timeout(300000),
  });
  const j = await r.json().catch(() => ({}));
  return { status: r.status, ...(j.resultado?.[fuente] || { ok: false, error: j.error || `HTTP ${r.status}` }) };
}

export async function probarOfertasPublicas({ apunta, secreto }) {
  const G = "ofertas";
  if (!secreto) { apunta(G, "sincronizar ofertas públicas", false, "la web de pruebas ya estaba abierta: ciérrala para que el banco la arranque con su clave"); return; }

  // 1. Sincronización normal.
  const n = await sincronizar("lanbide", secreto);
  apunta(G, "Lanbide se sincroniza entera", n.ok === true && n.guardadas > 300 && n.retiradaOmitida === false,
    n.ok ? `${n.guardadas} guardadas, ${n.nuevas} nuevas, ${n.retiradas} retiradas` : n.error);

  // 2. Con la base atascada: una oferta bloqueada más de los 15 s que aguanta la base.
  const db = new Client({ connectionString: cred("PRUEBAS_DATABASE_URL") });
  await db.connect();
  try {
    const { rows } = await db.query(`SELECT id, "scrapedAt"::text AS antes FROM "JobListing" WHERE "sourceName" = 'LANBIDE' AND "isActive" ORDER BY "scrapedAt" DESC, id LIMIT 1`);
    const { id, antes } = rows[0];
    await db.query("BEGIN");
    await db.query(`SELECT id FROM "JobListing" WHERE id = $1 FOR UPDATE`, [id]);
    const enCurso = sincronizar("lanbide", secreto);
    // Cuando el guardado se queda esperando por la oferta bloqueada, se cancela su orden
    // (lo que hizo la base de producción a los 15 s) y al momento se suelta el bloqueo.
    const vigia = new Client({ connectionString: cred("PRUEBAS_DATABASE_URL") });
    await vigia.connect();
    let cancelada = false;
    for (let i = 0; i < 240 && !cancelada; i++) {
      const { rows: w } = await vigia.query(`SELECT pid FROM pg_stat_activity WHERE wait_event_type = 'Lock' AND query LIKE '%INSERT INTO "JobListing"%'`);
      if (w.length) cancelada = (await vigia.query("SELECT pg_cancel_backend($1) AS ok", [w[0].pid])).rows[0].ok;
      else await new Promise((ok) => setTimeout(ok, 500));
    }
    await vigia.end();
    await new Promise((ok) => setTimeout(ok, 1500));
    await db.query("ROLLBACK");
    const b = await enCurso;
    const { rows: fila } = await db.query(`SELECT "scrapedAt"::text AS despues FROM "JobListing" WHERE id = $1`, [id]);
    const actualizada = fila[0].despues !== antes;
    apunta(G, "si la base corta el guardado de una oferta (lo del 19 dic), se reintenta y acaba bien",
      cancelada && b.ok === true && !b.fallidas && actualizada,
      !cancelada ? "la sincronización no llegó a esperar por la oferta bloqueada" : b.ok ? `${b.guardadas} guardadas, ${b.fallidas || 0} sin guardar; la del corte, ${actualizada ? "actualizada" : "SIN actualizar"}` : b.error);
  } finally {
    await db.query("ROLLBACK").catch(() => {});
    await db.end();
  }
}
