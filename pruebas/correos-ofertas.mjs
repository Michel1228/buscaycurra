// A QUÉ OFERTAS SE PUEDE MANDAR EL CV (22 dic 2026, Michel: «no me está dando el correo y
// me está presentando la oferta… arreglarlo de raíz»).
//
// Ocho ofertas inventadas en la base de PRUEBAS, del mismo puesto y pueblo. Se busca y se
// mira que salgan primero las que tienen un correo que vale (aunque sean más antiguas) y
// que las demás lleven a inscribirse. Luego se simula que la empresa no recibe el correo:
// el botón tiene que cambiar, no dejar a la persona en un aviso. No se manda nada: la
// petición de envío la contesta la propia prueba, no llega al servidor.
import path from "node:path";
import { createRequire } from "node:module";
import { WEB, cred, sesion, cookies } from "./web-pruebas.mjs";

const req = createRequire(path.join(process.cwd(), "package.json"));
const { Client } = req("pg");
const { chromium } = req("playwright");

const PUESTO = "Farolero";
const PUEBLO = "Villacorreo de Pruebas";
//        id                 empresa                      correo                              confianza  estado               días
const O = [
  ["prueba-correo-sin", "Faroles Sin Correo SL", null, null, null, 0],
  ["prueba-correo-dudoso", "Faroles Dudosos SL", "info@farolesdudosos.es", "media", [false, "dudoso"], 0],
  ["prueba-correo-web", "Faroles Publicados SL", "info@farolespublicados.es", "media", [true, "web"], 20],
  ["prueba-correo-web2", "Faroles Publicados SL", "info@farolespublicados.es", "media", [true, "web"], 21],
  ["prueba-correo-oferta", "Faroles Escritos SL", "rrhh@farolesescritos.es", "alta", null, 20],
  ["prueba-correo-malo", "Faroles Rebotados SL", "rrhh@farolesrebotados.es", "alta", [false, "rebotado"], 0],
  // El correo de una persona, escrito en un anuncio y copiado a otro de la misma empresa.
  ["prueba-correo-persona", "Faroles Personales SL", "lucia.inventada@farolespersonales.es", "alta", [true, "solo_su_oferta"], 20],
  ["prueba-correo-copia", "Faroles Personales SL", "lucia.inventada@farolespersonales.es", "media", null, 0],
];

export async function probarCorreosOfertas({ apunta, carpeta }) {
  const G = "correos";
  const db = new Client({ connectionString: cred("PRUEBAS_DATABASE_URL") });
  await db.connect();
  let nav = null;
  const ids = O.map((o) => o[0]);
  const limpiar = async () => {
    await db.query(`DELETE FROM "JobListing" WHERE id = ANY($1) AND "sourceName" = 'PRUEBA_CORREOS'`, [ids]);
    await db.query("DELETE FROM correo_estado WHERE empresa LIKE 'faroles % sl'");
  };
  try {
    // Las mismas tablas que crea scripts/vps/correos-enviables.js en producción.
    await db.query(`CREATE TABLE IF NOT EXISTS correo_estado (empresa text NOT NULL, pais text NOT NULL, email text NOT NULL,
      enviable boolean NOT NULL, motivo text NOT NULL, ofertas int NOT NULL DEFAULT 1, actualizado_en timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (empresa, pais, email))`);
    await db.query(`CREATE TABLE IF NOT EXISTS correo_buzon (email text PRIMARY KEY, resultado text NOT NULL, comprobado_en timestamptz NOT NULL DEFAULT now())`);
    await limpiar();
    for (const [id, empresa, correo, confianza, estado, dias] of O) {
      await db.query(
        `INSERT INTO "JobListing" (id, title, company, description, sector, city, province, "sourceUrl", "sourceName", "isActive", "createdAt", "scrapedAt", country, "contactEmail", "contactEmailConfianza")
         VALUES ($1, $2, $3, 'Oferta inventada para el banco de pruebas.', 'OTRO'::"JobSector", $4, 'Navarra', $5, 'PRUEBA_CORREOS', true, now() - $6 * interval '1 day', now() - $6 * interval '1 day', 'es', $7, $8)`,
        [id, `${PUESTO}/a ${id.endsWith("2") ? "de noche " : id.endsWith("copia") ? "de día " : ""}${empresa.split(" ")[1]}`, empresa, PUEBLO, `https://example.com/${id}`, dias, correo, confianza]);
      if (estado) await db.query("INSERT INTO correo_estado (empresa, pais, email, enviable, motivo) VALUES ($1, 'es', $2, $3, $4) ON CONFLICT DO NOTHING", [empresa.toLowerCase(), correo, ...estado]);
    }

    const r = await (await fetch(`${WEB}/api/jobs/search?keyword=${PUESTO}&location=${encodeURIComponent(PUEBLO)}&country=ES`)).json();
    const salen = (r.ofertas || []).map((o) => o.id);
    const con = (r.ofertas || []).filter((o) => o.emailEmpresa).map((o) => o.id);
    apunta(G, "primero las que se pueden solicitar aquí, aunque sean más antiguas",
      salen.length === 8 && ["prueba-correo-web", "prueba-correo-web2", "prueba-correo-oferta", "prueba-correo-persona"].every((i) => salen.slice(0, 4).includes(i)), salen.map((i) => i.slice(14)).join(", "));
    apunta(G, "por turnos: dos empresas distintas antes que dos ofertas de la misma", /web2?$/.test(salen[3]), salen.slice(0, 4).map((i) => i.slice(14)).join(", "));
    apunta(G, "el correo dudoso y el que rebotó no se ofrecen", con.length === 4 && r.totalDirectas === 4, `con correo: ${con.map((i) => i.slice(14)).join(", ")} · directas: ${r.totalDirectas}`);
    apunta(G, "el correo de una persona vale en el anuncio que lo lleva escrito, no en los demás de su empresa", con.includes("prueba-correo-persona") && salen.includes("prueba-correo-copia") && !con.includes("prueba-correo-copia"), `con correo: ${con.map((i) => i.slice(14)).join(", ")}`);
    // Los títulos dicen «Farolero/a»: quien busca «farolera» tiene que verlas todas igual.
    const f = await (await fetch(`${WEB}/api/jobs/search?keyword=farolera&location=${encodeURIComponent(PUEBLO)}&country=ES`)).json();
    apunta(G, "buscar en femenino encuentra lo mismo que en masculino", (f.ofertas || []).length === salen.length && f.source === "database", `farolera: ${(f.ofertas || []).length} · Farolero: ${salen.length} · ${f.source}`);
    // Con varias palabras va por otra consulta: «Farolero/a de noche» es una sola.
    const v = await (await fetch(`${WEB}/api/jobs/search?keyword=${encodeURIComponent("farolera de noche")}&location=${encodeURIComponent(PUEBLO)}&country=ES`)).json();
    apunta(G, "y también cuando el puesto lleva varias palabras", (v.ofertas || []).map((o) => o.id).join() === "prueba-correo-web2", `farolera de noche: ${(v.ofertas || []).map((o) => o.id.slice(14)).join(", ") || "ninguna"} · ${v.source}`);
    const ficha = await (await fetch(`${WEB}/api/jobs/detail?id=prueba-correo-dudoso`)).json();
    const ficha2 = await (await fetch(`${WEB}/api/jobs/detail?id=prueba-correo-web`)).json();
    const copia = await (await fetch(`${WEB}/api/jobs/detail?id=prueba-correo-copia`)).json();
    apunta(G, "la ficha dice lo mismo que la búsqueda", !ficha.oferta?.emailEmpresa && copia.oferta?.id && !copia.oferta.emailEmpresa && ficha2.oferta?.emailEmpresa === "info@farolespublicados.es",
      `dudoso: ${ficha.oferta?.emailEmpresa || "sin correo"} · publicado: ${ficha2.oferta?.emailEmpresa || "sin correo"}`);

    nav = await chromium.launch({ channel: "msedge" });
    const ctx = await nav.newContext({ viewport: { width: 390, height: 844 } });
    await ctx.addCookies(cookies(await sesion("cand-esencial@example.com")));
    const pg = await ctx.newPage();
    // El envío no sale del navegador: se contesta aquí lo que diría un correo que no recibe.
    let pedidos = 0;
    await pg.route("**/api/cv-sender/send", (ruta) => { pedidos++; return ruta.fulfill({ status: 400, contentType: "application/json", body: JSON.stringify({ error: "Ese buzón no existe.", correoNoSirve: true }) }); });
    // La cuenta de pruebas no tiene CV y sin CV el botón está apagado: aquí se da por subido.
    await pg.route("**/api/gusi/cv?userId=*", (ruta) => ruta.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify({ cv_exists: true }) }));
    pg.on("dialog", (d) => d.accept());
    await pg.goto(`${WEB}/app/ofertas/prueba-correo-oferta`, { waitUntil: "load", timeout: 240000 });
    const enviar = pg.getByRole("button", { name: /Enviar mi CV/ }).first();
    await enviar.waitFor({ timeout: 60000 });
    await pg.waitForTimeout(2000);
    await enviar.click();
    const directo = pg.getByRole("link", { name: "Inscribirme en la oferta" }).first();
    const href = await directo.getAttribute("href", { timeout: 12000 }).catch(() => null);
    await pg.screenshot({ path: path.join(carpeta, "capturas", "correo-no-sirve.png") }).catch(() => {});
    apunta(G, "si al enviar el correo no recibe, el botón pasa a «Inscribirme en la oferta»", href === "https://example.com/prueba-correo-oferta" && pedidos === 1, `enlace: ${href || "no sale"} · peticiones: ${pedidos}`);
  } finally {
    await nav?.close();
    await limpiar().catch(() => {});
    await db.end();
  }
}
