// GUZZI CONOCE A SU USUARIO — las pruebas del banco (19 dic 2026).
//
// Michel, en una llamada: «Búscame trabajo en Tudela» → «¿de qué quieres que te busque?»;
// «lee mi currículum, que sabes a lo que me he dedicado» → «no tengo acceso a ello».
// A la llamada no le llegaba nada de la persona y al chat, cinco líneas del CV.
//
// En la base de PRUEBAS se le pone a cand-esencial@example.com un CV inventado («Lucía»,
// carretillera y camarera en Tudela) y tres ofertas de Tudela, y se comprueba:
// - el chat, sin decirle de qué, busca por su CV y encuentra esas ofertas;
// - el chat (con la IA gratuita de Groq) sabe a qué se ha dedicado y no dice «no tengo acceso»;
// - la llamada lleva su CV en las instrucciones, SIN teléfono, correo ni apellidos;
// - la búsqueda de la llamada sin puesto (/api/ofertas/para-ti?ciudad=) trae lo de su CV;
// - al abrir el chat, Guzzi enseña las ofertas nuevas de sus alertas (y no las repite).
// Al acabar se deja todo como estaba (sin CV y sin esas ofertas).
import path from "node:path";
import { createRequire } from "node:module";
import { WEB, SB, cred, sesion, cookies } from "./web-pruebas.mjs";

const req = createRequire(path.join(process.cwd(), "package.json"));
const { Client } = req("pg");
const { chromium } = req("playwright");

const CV = {
  nombre: "Lucía", apellidos: "Inventada Pruebas", email: "lucia.inventada@example.com", telefono: "600111222",
  ciudad: "Tudela, Navarra", subtitulo: "Carretillera y mozo de almacén",
  perfilProfesional: "Carretillera con carné y experiencia en almacén y en hostelería.",
  experiencia: [
    { fechas: "2021-2024", puesto: "Carretillera", empresa: "Almacenes Ribera Inventada", ubicacion: "Tudela", descripcion: "Carga y descarga de camiones con carretilla elevadora." },
    { fechas: "2018-2020", puesto: "Camarera de barra", empresa: "Bar La Plaza Inventado", ubicacion: "Tudela", descripcion: "Barra y comedor en temporada alta." },
  ],
  formacion: [{ titulo: "Carné de carretillero", centro: "Centro Inventado", ubicacion: "Tudela" }],
  idiomas: "Español, Inglés básico", aptitudes: "Trabajo en equipo, Puntualidad",
};
const OFERTAS = [
  ["prueba-guzzi-1", "Carretillero/a turno de mañana", "Logística Inventada"],
  ["prueba-guzzi-2", "Mozo/a de almacén con carretilla", "Almacenes del Ebro Inventados"],
  ["prueba-guzzi-3", "Camarero/a de barra", "Cafetería Inventada"],
];
const IDS = OFERTAS.map((o) => o[0]);
// La trampa: lo suyo, pero en Tudela de Duero (Valladolid). No tiene que salir (19 dic 2026: salía).
const TRAMPA = "prueba-guzzi-duero";

const chat = (s, message, history = []) => fetch(`${WEB}/api/gusi/chat`, {
  method: "POST", headers: { Authorization: `Bearer ${s.access_token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ message, history }), signal: AbortSignal.timeout(120000),
}).then((r) => r.json());

export async function probarGuzziConoce({ apunta, carpeta }) {
  const G = "guzzi";
  const s = await sesion("cand-esencial@example.com");
  const yo = s.user.id;
  const db = new Client({ connectionString: cred("PRUEBAS_DATABASE_URL") });
  await db.connect();
  const yaTenia = (await db.query("SELECT count(*)::int AS n FROM user_cvs WHERE user_id = $1", [yo])).rows[0].n;
  let avisoId = null;
  if (yaTenia) { await db.end(); apunta(G, "preparar el CV de pruebas", false, "la cuenta de pruebas ya tiene un CV: no lo toco"); return; }
  try {
    await db.query("INSERT INTO user_cvs (user_id, nombre, html, form_data) VALUES ($1, 'CV de pruebas de Guzzi', '<p>pruebas</p>', $2)", [yo, CV]);
    const sembrar = [...OFERTAS.map((o) => [...o, "Tudela, Navarra", "Navarra"]),
      [TRAMPA, "Carretillero/a de Duero", "Bodegas Inventadas", "Tudela de Duero, Valladolid", "Valladolid"]];
    for (const [id, titulo, empresa, ciudad, provincia] of sembrar) {
      await db.query(
        `INSERT INTO "JobListing" (id, title, company, description, sector, city, province, "sourceUrl", "sourceName", "isActive", "createdAt", country)
         VALUES ($1, $2, $3, 'Oferta inventada para el banco de pruebas.', 'OTRO'::"JobSector", $4, $5, 'https://example.com/oferta', 'PRUEBA_GUZZI', true, now(), 'es')
         ON CONFLICT (id) DO UPDATE SET "isActive" = true, "createdAt" = now(), city = EXCLUDED.city, province = EXCLUDED.province`,
        [id, titulo, empresa, ciudad, provincia]);
    }

    // 1. Chat: «Búscame trabajo en Tudela», sin decir de qué.
    const r1 = await chat(s, "Búscame trabajo en Tudela");
    const ids1 = (r1.jobs || []).map((j) => String(j.id).replace(/^db-/, ""));
    const suyas = ids1.filter((id) => IDS.includes(id)).length;
    apunta(G, "chat: «Búscame trabajo en Tudela» busca por su CV sin preguntar «¿de qué?»",
      r1.action === "search_results" && suyas >= 2 && !ids1.includes(TRAMPA) && /por lo que has hecho/i.test(r1.reply || ""),
      `${r1.action}: ${suyas} de las 3 de su CV${ids1.includes(TRAMPA) ? " y UNA DE TUDELA DE DUERO" : ""} ·«${String(r1.reply || r1.error || "").slice(0, 120).replace(/\n/g, " ")}»`);

    // 2. Chat con la IA: «lee mi currículum».
    const r2 = await chat(s, "Lee mi currículum, que sabes a lo que me he dedicado. ¿A qué me he dedicado?");
    const t2 = String(r2.reply || "");
    const sabe = /carretill/i.test(t2) && /(camarer|barra|hostel)/i.test(t2);
    const niega = /no tengo acceso|no puedo (ver|acceder|leer)|no tengo tu (cv|curr)/i.test(t2);
    apunta(G, "chat: sabe a qué se ha dedicado y no dice «no tengo acceso»", sabe && !niega,
      `«${t2.slice(0, 160).replace(/\n/g, " ")}»`);

    // 3. Llamada: lo que lleva el pase.
    const rp = await fetch(`${WEB}/api/gusi/llamada`, {
      method: "POST", headers: { Authorization: `Bearer ${s.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ accion: "empezar" }), signal: AbortSignal.timeout(60000),
    });
    const p = await rp.json().catch(() => ({}));
    if (p.id) {
      await fetch(`${WEB}/api/gusi/llamada`, {
        method: "POST", headers: { Authorization: `Bearer ${s.access_token}`, "Content-Type": "application/json" },
        body: JSON.stringify({ accion: "colgar", id: p.id }),
      }).catch(() => {});
    }
    const inst = String(p.setup?.systemInstruction?.parts?.[0]?.text || "");
    const lleva = ["Carretillera", "Almacenes Ribera Inventada", "Camarera de barra", "Carné de carretillero", "Lucía"].filter((x) => inst.includes(x));
    apunta(G, "llamada: Guzzi recibe su CV y le saluda por su nombre", rp.ok && lleva.length === 5 && /salúdale por su nombre/i.test(inst),
      rp.ok ? `lleva ${lleva.length}/5 datos del CV` : `HTTP ${rp.status} ${p.error || ""}`);
    const sobra = ["600111222", "lucia.inventada@example.com", "Inventada Pruebas"].filter((x) => inst.includes(x));
    apunta(G, "llamada: sin teléfono, correo ni apellidos", rp.ok && sobra.length === 0, sobra.length ? `se cuela: ${sobra.join(", ")}` : "nada de eso");
    const herramienta = p.setup?.tools?.[0]?.functionDeclarations?.[0];
    apunta(G, "llamada: buscar_ofertas deja buscar sin puesto", !!herramienta && !(herramienta.parameters?.required || []).includes("puesto"),
      herramienta ? `obligatorios: ${(herramienta.parameters?.required || []).join(", ") || "ninguno"}` : "sin herramienta");

    // 4. La búsqueda de la llamada sin puesto.
    const rt = await fetch(`${WEB}/api/ofertas/para-ti?ciudad=Tudela`, { headers: { Authorization: `Bearer ${s.access_token}` }, signal: AbortSignal.timeout(60000) });
    const t = await rt.json().catch(() => ({}));
    const deTudela = (t.ofertas || []).filter((o) => IDS.includes(o.id)).length;
    const duero = (t.ofertas || []).some((o) => o.id === TRAMPA);
    apunta(G, "llamada: «búscame trabajo en Tudela» sin puesto trae lo de su CV (y nada de Tudela de Duero)", t.estado === "ok" && deTudela >= 2 && !duero,
      `${t.estado}: ${deTudela} de las 3${duero ? " y UNA DE TUDELA DE DUERO" : ""} ·puestos ${(t.puestos || []).join(", ")}`);

    // 5. Lo nuevo al abrir el chat: un aviso de alerta sin leer con las tres ofertas.
    const K = cred("PRUEBAS_SUPABASE_SECRET");
    const rest = (q, init = {}) => fetch(`${SB}/rest/v1/notificaciones${q}`, { ...init, headers: { apikey: K, Authorization: `Bearer ${K}`, "Content-Type": "application/json", Prefer: "return=representation", ...(init.headers || {}) } });
    const creado = await rest("", { method: "POST", body: JSON.stringify({
      user_id: yo, tipo: "alerta_empleo", titulo: "3 nuevas ofertas de carretillera", mensaje: "Prueba del banco", leida: false,
      datos: { keyword: "Carretillera", location: "Tudela", total: "3", job_id: IDS[0], job_ids: IDS.join(",") } }) }).then((r) => r.json());
    avisoId = creado?.[0]?.id || null;
    let nav = null;
    try {
      nav = await chromium.launch({ channel: "msedge" });
      const ctx = await nav.newContext({ viewport: { width: 390, height: 844 } });
      await ctx.addCookies(cookies(s));
      const pg = await ctx.newPage();
      await pg.goto(`${WEB}/app/gusi`, { waitUntil: "load", timeout: 240000 });
      const visto = await pg.getByText("Mientras no estabas").first().waitFor({ timeout: 90000 }).then(() => true).catch(() => false);
      const texto = await pg.locator("body").innerText();
      const tarjetas = OFERTAS.filter(([, titulo]) => texto.includes(titulo)).length;
      await pg.screenshot({ path: path.join(carpeta, "capturas", "guzzi-novedades.png") }).catch(() => {});
      apunta(G, "al abrir el chat, Guzzi enseña las ofertas nuevas de sus alertas", visto && tarjetas >= 2, `${visto ? "sale el aviso" : "NO sale el aviso"}, ${tarjetas}/3 ofertas en pantalla`);
      // Marcadas como leídas: la próxima vez no se repiten.
      let leida = false;
      for (let i = 0; i < 20 && !leida; i++) {
        await pg.waitForTimeout(500);
        leida = (await rest(`?id=eq.${avisoId}&select=leida`).then((r) => r.json()))?.[0]?.leida === true;
      }
      const otra = await fetch(`${WEB}/api/gusi/novedades`, { headers: { Authorization: `Bearer ${s.access_token}` } }).then((r) => r.json());
      apunta(G, "lo ya enseñado no se repite (queda leído en la campanita)", leida && (otra.jobs || []).length === 0, `leído: ${leida} · después: ${(otra.jobs || []).length} ofertas`);
    } finally {
      await nav?.close();
    }
  } finally {
    if (avisoId) await fetch(`${SB}/rest/v1/notificaciones?id=eq.${avisoId}`, { method: "DELETE", headers: { apikey: cred("PRUEBAS_SUPABASE_SECRET"), Authorization: `Bearer ${cred("PRUEBAS_SUPABASE_SECRET")}` } }).catch(() => {});
    await fetch(`${SB}/rest/v1/gusi_conversations?user_id=eq.${yo}`, { method: "DELETE", headers: { apikey: cred("PRUEBAS_SUPABASE_SECRET"), Authorization: `Bearer ${cred("PRUEBAS_SUPABASE_SECRET")}` } }).catch(() => {});
    await db.query("DELETE FROM user_cvs WHERE user_id = $1 AND nombre = 'CV de pruebas de Guzzi'", [yo]).catch(() => {});
    await db.query(`DELETE FROM "JobListing" WHERE id = ANY($1) AND "sourceName" = 'PRUEBA_GUZZI'`, [[...IDS, TRAMPA]]).catch(() => {});
    await db.end();
  }
}
