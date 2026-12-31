// LO QUE VE GOOGLE DE UNA OFERTA (31 dic 2026).
//
// Ofertas inventadas en la base de PRUEBAS, vistas en la ficha pública tal como
// la recibe Google (sin navegador). Una oferta que la fuente ha quitado antes de
// su fecha tiene que decir que está cerrada, llevar noindex, no ofrecer mandar
// el CV y no ir marcada como JobPosting: el 31 dic había 4.344 que salían
// abiertas. Y las pantallas de registro, cerradas a Google: en un mes leyó y
// descartó 69.040.
import path from "node:path";
import { createRequire } from "node:module";
import { WEB, cred } from "./web-pruebas.mjs";

const { Client } = createRequire(path.join(process.cwd(), "package.json"))("pg");
const DIA = 864e5;
const OFERTAS = [
  { id: "prueba-google-viva", ciudad: "Tudela, Navarra", empresa: "Bar Inventado Google", activa: true, caduca: 30, fuente: "PRUEBA_GOOGLE" },
  { id: "prueba-google-pais", ciudad: "España", empresa: "Bar Inventado Google", activa: true, caduca: 30, fuente: "PRUEBA_GOOGLE" },
  { id: "prueba-google-retirada", ciudad: "Tudela, Navarra", empresa: "Bar Inventado Google", activa: false, caduca: 30, fuente: "PRUEBA_GOOGLE" },
  { id: "prueba-google-oficial", ciudad: "Bilbao, Bizkaia", empresa: "", activa: false, caduca: 30, fuente: "LANBIDE" },
  { id: "prueba-google-caducada", ciudad: "Tudela, Navarra", empresa: "Bar Inventado Google", activa: true, caduca: -2, fuente: "PRUEBA_GOOGLE" },
];

export async function probarGoogle({ apunta }) {
  const G = "google";
  const db = new Client({ connectionString: cred("PRUEBAS_DATABASE_URL") });
  await db.connect();
  try {
    for (const o of OFERTAS) {
      await db.query(
        `INSERT INTO "JobListing" (id, title, company, description, sector, city, province, "sourceUrl", "sourceName", "isActive", "createdAt", "expiresAt", country)
         VALUES ($1, 'Camarero/a prueba Google', $2, 'Oferta inventada para el banco de pruebas.', 'OTRO'::"JobSector", $3, NULL, 'https://example.com/oferta', $4, $5, now(), $6, 'es')
         ON CONFLICT (id) DO UPDATE SET "isActive" = $5, "expiresAt" = $6, city = $3`,
        [o.id, o.empresa, o.ciudad, o.fuente, o.activa, new Date(Date.now() + o.caduca * DIA)]);
    }
    const ver = async (id) => {
      const r = await fetch(`${WEB}/empleo/oferta/${id}`);
      const h = await r.text();
      const marca = [...h.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1])).find((j) => j["@type"] === "JobPosting");
      const enlaces = [...h.matchAll(/<a\s[^>]*>/g)].map((m) => m[0]);
      return {
        estado: r.status, marca,
        noindex: /<meta name="robots" content="[^"]*noindex/.test(h),
        cerrada: h.includes("Esta oferta ya está cerrada"),
        registro: enlaces.filter((a) => a.includes("/auth/registro")),
        privados: enlaces.filter((a) => /href="\/(auth|app)\//.test(a)),
        inscribirse: />Inscribirme en /.test(h.replace(/<!-- -->/g, "")),
      };
    };
    const [viva, pais, retirada, oficial, caducada] = [await ver(OFERTAS[0].id), await ver(OFERTAS[1].id), await ver(OFERTAS[2].id), await ver(OFERTAS[3].id), await ver(OFERTAS[4].id)];

    apunta(G, "oferta viva: indexable, marcada para Google con su ciudad y con botón",
      viva.estado === 200 && !viva.noindex && !viva.cerrada && viva.marca?.jobLocation.address.addressLocality === "Tudela, Navarra" && viva.registro.length > 0,
      `HTTP ${viva.estado} · ciudad: ${viva.marca?.jobLocation.address.addressLocality ?? "sin marcar"} · botones: ${viva.registro.length}`);
    apunta(G, "los enlaces de la ficha al registro van con nofollow",
      viva.privados.length > 0 && [...viva.privados, ...retirada.privados].every((a) => a.includes('rel="nofollow"')),
      `${viva.privados.length + retirada.privados.length} enlaces`);
    apunta(G, "si la ciudad es «España», a Google solo se le dice el país",
      !!pais.marca && !("addressLocality" in pais.marca.jobLocation.address) && pais.marca.jobLocation.address.addressCountry === "ES",
      JSON.stringify(pais.marca?.jobLocation.address ?? null));
    for (const [que, f] of [["retirada por la fuente antes de su fecha", retirada], ["de un servicio público, retirada", oficial], ["caducada", caducada]]) {
      apunta(G, `oferta ${que}: dice que está cerrada, con noindex, sin marcar y sin botón`,
        f.estado === 200 && f.cerrada && f.noindex && !f.marca && f.registro.length === 0 && !f.inscribirse,
        `cerrada: ${f.cerrada} · noindex: ${f.noindex} · marcada: ${!!f.marca} · botones: ${f.registro.length + (f.inscribirse ? 1 : 0)}`);
    }
    const robots = (await (await fetch(`${WEB}/robots.txt`)).text()).replace(/\r/g, "");
    const google = robots.split("User-agent: Googlebot\n")[1]?.split(/\nUser-agent:|\nSitemap:/)[0] ?? "";
    apunta(G, "robots.txt: Google no entra en /app/, /auth/, /api/ ni /admin",
      ["/app/", "/auth/", "/api/", "/admin"].every((r) => google.split("\n").includes(`Disallow: ${r}`)), "");
  } finally {
    await db.query(`DELETE FROM "JobListing" WHERE id = ANY($1)`, [OFERTAS.map((o) => o.id)]).catch(() => {});
    await db.end();
  }
}
