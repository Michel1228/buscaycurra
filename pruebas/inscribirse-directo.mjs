// SIN CORREO, DIRECTO A LA OFERTA (20 dic 2026, pedido de Michel: «el acceso
// directo, lo más directo posible»).
//
// Dos ofertas inventadas en la base de PRUEBAS: una con el correo de la empresa y
// otra sin él. En la tarjeta (Guardados) y en la ficha, la que tiene correo ofrece
// «Enviar CV» y la que no, «Inscribirme en la oferta» con el enlace de la oferta
// original. Antes la de sin correo ofrecía «Enviar CV» y acababa en «te avisamos
// cuando lo encontremos», y nadie avisaba.
//
// No se pulsa ningún botón: solo se mira lo que sale en pantalla.
import path from "node:path";
import { createRequire } from "node:module";
import { WEB, cred, sesion, cookies } from "./web-pruebas.mjs";

const req = createRequire(path.join(process.cwd(), "package.json"));
const { Client } = req("pg");
const { chromium } = req("playwright");

const ENLACE = "https://example.com/oferta-directa-de-prueba";
const CON = ["prueba-directo-con", "Mozo/a de almacén prueba directo", "Almacenes Inventados Directo", "rrhh@almacenes-inventados-directo.es"];
const SIN = ["prueba-directo-sin", "Dependiente/a prueba directo", "Tiendas Inventadas Directo", null];

export async function probarInscribirseDirecto({ apunta, carpeta }) {
  const G = "directo";
  const s = await sesion("cand-esencial@example.com");
  const yo = s.user.id;
  const db = new Client({ connectionString: cred("PRUEBAS_DATABASE_URL") });
  await db.connect();
  // La base de pruebas no la traía: la misma que en producción.
  await db.query(`CREATE TABLE IF NOT EXISTS saved_jobs (id serial PRIMARY KEY, user_id uuid NOT NULL, job_id text NOT NULL,
    created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(), UNIQUE (user_id, job_id))`);
  let nav = null;
  try {
    for (const [id, titulo, empresa, correo] of [CON, SIN]) {
      await db.query(
        `INSERT INTO "JobListing" (id, title, company, description, sector, city, province, "sourceUrl", "sourceName", "isActive", "createdAt", country, "contactEmail", "contactEmailConfianza")
         VALUES ($1, $2, $3, 'Oferta inventada para el banco de pruebas.', 'OTRO'::"JobSector", 'Tudela, Navarra', 'Navarra', $4, 'PRUEBA_DIRECTO', true, now(), 'es', $5, $6)
         ON CONFLICT (id) DO UPDATE SET "isActive" = true, "contactEmail" = $5, "contactEmailConfianza" = $6`,
        [id, titulo, empresa, ENLACE, correo, correo ? "alta" : null]);
      await db.query("INSERT INTO saved_jobs (user_id, job_id) VALUES ($1, $2) ON CONFLICT DO NOTHING", [yo, id]);
    }

    nav = await chromium.launch({ channel: "msedge" });
    const ctx = await nav.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addCookies(cookies(s));
    const pg = await ctx.newPage();

    // 1. La tarjeta, en Guardados.
    await pg.goto(`${WEB}/app/guardados`, { waitUntil: "load", timeout: 240000 });
    const tarjeta = (titulo) => pg.locator("div", { has: pg.getByText(titulo, { exact: true }) })
      .filter({ has: pg.locator("a, button") }).last();
    await pg.getByText(SIN[1], { exact: true }).first().waitFor({ timeout: 90000 }).catch(() => {});
    const tSin = tarjeta(SIN[1]);
    const tCon = tarjeta(CON[1]);
    const hrefSin = await tSin.getByRole("link", { name: "Inscribirme en la oferta" }).first().getAttribute("href", { timeout: 5000 }).catch(() => null);
    const enviarEnSin = await tSin.getByRole("button", { name: /Enviar CV/ }).count();
    const enviarEnCon = await tCon.getByRole("button", { name: /Enviar CV/ }).count();
    const inscribirseEnCon = await tCon.getByRole("link", { name: "Inscribirme en la oferta" }).count();
    await pg.screenshot({ path: path.join(carpeta, "capturas", "inscribirse-directo-tarjetas.png"), fullPage: true }).catch(() => {});
    apunta(G, "tarjeta sin correo: «Inscribirme en la oferta» con el enlace de la oferta, sin «Enviar CV»",
      hrefSin === ENLACE && enviarEnSin === 0, `enlace: ${hrefSin || "no sale"} · «Enviar CV»: ${enviarEnSin}`);
    apunta(G, "tarjeta con correo: sigue con «Enviar CV»", enviarEnCon > 0 && inscribirseEnCon === 0,
      `«Enviar CV»: ${enviarEnCon} · «Inscribirme»: ${inscribirseEnCon}`);

    // 2. La ficha de cada una.
    const ficha = async (id) => {
      await pg.goto(`${WEB}/app/ofertas/${id}`, { waitUntil: "load", timeout: 240000 });
      await pg.getByRole("heading").first().waitFor({ timeout: 90000 }).catch(() => {});
      await pg.waitForTimeout(1500);
      return {
        href: await pg.getByRole("link", { name: "Inscribirme en la oferta" }).first().getAttribute("href", { timeout: 5000 }).catch(() => null),
        enviar: await pg.getByRole("button", { name: /Enviar mi CV/ }).count(),
      };
    };
    const fSin = await ficha(SIN[0]);
    await pg.screenshot({ path: path.join(carpeta, "capturas", "inscribirse-directo-ficha.png") }).catch(() => {});
    const fCon = await ficha(CON[0]);
    apunta(G, "ficha sin correo: «Inscribirme en la oferta» directo a la oferta, sin «Enviar mi CV»",
      fSin.href === ENLACE && fSin.enviar === 0, `enlace: ${fSin.href || "no sale"} · «Enviar mi CV»: ${fSin.enviar}`);
    apunta(G, "ficha con correo: sigue con «Enviar mi CV»", fCon.enviar > 0 && !fCon.href,
      `«Enviar mi CV»: ${fCon.enviar} · «Inscribirme»: ${fCon.href ? "sí" : "no"}`);
  } finally {
    await nav?.close();
    await db.query("DELETE FROM saved_jobs WHERE user_id = $1 AND job_id = ANY($2)", [yo, [CON[0], SIN[0]]]).catch(() => {});
    await db.query(`DELETE FROM "JobListing" WHERE id = ANY($1) AND "sourceName" = 'PRUEBA_DIRECTO'`, [[CON[0], SIN[0]]]).catch(() => {});
    await db.end();
  }
}
