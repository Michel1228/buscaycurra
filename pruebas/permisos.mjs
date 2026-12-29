// LA LLAVE PÚBLICA — pruebas del banco (29 dic 2026).
//
// La llave pública de Supabase va en el JavaScript de la web: la tiene cualquiera. En la base de
// pruebas había 22 tablas abiertas (lo avisó Supabase), y en la real se podían meter ofertas y avisos.
// Se intenta con la clave primaria a null: esa fila no se puede guardar nunca. 42501 = cerrada.
import pg from "pg";
import { SB, PUB, cred } from "./web-pruebas.mjs";

export async function probarPermisos({ apunta }) {
  const db = new pg.Client({ connectionString: cred("PRUEBAS_DATABASE_URL") });
  await db.connect();
  const { rows } = await db.query(`select c.relname t, c.relrowsecurity candado,
      (select array_agg(a.attname::text) from pg_index i join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any(i.indkey) where i.indrelid = c.oid and i.indisprimary) claves
    from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r', 'p')`);
  await db.end();
  const abiertas = rows.filter((r) => !r.candado).map((r) => r.t);
  apunta("permisos", "todas las tablas tienen el candado puesto", abiertas.length === 0, abiertas.length ? `sin candado: ${abiertas.join(", ")}` : `${rows.length} tablas`);

  const entran = (await Promise.all(rows.filter((r) => r.claves).map(async (r) => {
    const x = await fetch(`${SB}/rest/v1/${r.t}`, {
      method: "POST", headers: { apikey: PUB, Authorization: `Bearer ${PUB}`, "Content-Type": "application/json", Prefer: "return=minimal" },
      body: JSON.stringify(Object.fromEntries(r.claves.map((c) => [c, null]))),
    });
    return (await x.json().catch(() => null))?.code === "42501" ? null : r.t;
  }))).filter(Boolean);
  apunta("permisos", "con la llave pública no se escribe en ninguna tabla", entran.length === 0, entran.length ? `aceptan filas: ${entran.join(", ")}` : "todas la rechazan");
}
