// AVISOS DE GUZZI EN EL MÓVIL — las pruebas del banco (19 dic 2026).
//
// Michel: «si ha llegado una oferta nueva, que te la mande». En Android no llegaba ningún
// aviso: el WebView no tiene el push del navegador. Ahora van por Firebase (lib/push-nativo.ts)
// y la web, dentro de la app 1.0.10, pide permiso y guarda el token (components/AvisosMovil.tsx).
//
// Lo que se comprueba, en la web y la base de PRUEBAS:
// - Firebase de verdad acepta la clave del servidor (a un token inventado: no llega a nadie);
// - con una clave rota NO se borran las suscripciones de la gente;
// - /api/push/subscribe guarda el token, rechaza basura y, si el teléfono cambia de cuenta,
//   deja de avisar a la anterior;
// - en la app 1.0.10 (puente nativo de mentira) Guzzi pregunta en su chat, y al decir que sí
//   se pide el permiso, se crea el canal y el token queda guardado;
// - tocar un aviso abre lo que dice; con el permiso ya dado se registra solo, sin preguntar;
// - en la app 1.0.9 (sin Firebase) ni se pregunta ni se pide el token: la cerraría;
// - el envío de alertas entero: alerta + oferta nueva → el móvil recibe el aviso de Guzzi
//   (aquí Firebase dice «token no válido» y se borra) y la oferta sale en su chat.
// Al acabar se deja todo como estaba.
import path from "node:path";
import { spawnSync } from "node:child_process";
import { generateKeyPairSync } from "node:crypto";
import { createRequire } from "node:module";
import { WEB, SB, cred, sesion, cookies, claveFcm } from "./web-pruebas.mjs";

const req = createRequire(path.join(process.cwd(), "package.json"));
const { Client } = req("pg");
const { chromium } = req("playwright");

const UA_ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const TOKEN_INVENTADO = (n) => `pruebaBanco${n}:APA91b${"x".repeat(140)}`;
const OFERTA = "prueba-avisos-1";
// [id, ciudad de la oferta, provincia, días desde que se publicó]
const ZONAS = [["prueba-avisos-2", "Málaga", "Málaga", 0], ["prueba-avisos-3", "Burriana", "Castellón", 0], ["prueba-avisos-4", "Gijón", "Asturias", 5]];

// Las mismas tablas que producción (pg_dump del 19 dic 2026), por si la base de pruebas no las tiene.
const TABLAS = `
CREATE TABLE IF NOT EXISTS push_subscriptions (id serial PRIMARY KEY, user_id text NOT NULL, endpoint text NOT NULL,
  p256dh text NOT NULL, auth text NOT NULL, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now(),
  UNIQUE (user_id, endpoint));
CREATE TABLE IF NOT EXISTS job_alerts (id serial PRIMARY KEY, user_id uuid NOT NULL, keyword text DEFAULT '' NOT NULL,
  location text DEFAULT '' NOT NULL, frequency text DEFAULT 'daily' NOT NULL CHECK (frequency IN ('daily','weekly')),
  created_at timestamptz DEFAULT now(), last_sent_at timestamptz, active boolean DEFAULT true NOT NULL, updated_at timestamptz DEFAULT now());
CREATE TABLE IF NOT EXISTS alert_sent_jobs (user_id uuid NOT NULL, job_id text NOT NULL, sent_at timestamptz DEFAULT now() NOT NULL,
  PRIMARY KEY (user_id, job_id));
CREATE TABLE IF NOT EXISTS user_contacts (user_id uuid PRIMARY KEY, email text, whatsapp_phone text, whatsapp_alertas boolean DEFAULT false,
  full_name text, updated_at timestamptz DEFAULT now(), created_at timestamptz DEFAULT now(), oficio text);`;

/**
 * El puente nativo de Capacitor, de mentira: lo que la app de Android le da a la web.
 * Apunta cada llamada en window.__avisos para poder mirarla.
 */
function puenteFalso({ permiso, token }) {
  const a = { llamadas: [], oyentes: [], permiso, token };
  window.__avisos = a;
  window.androidBridge = { postMessage() {} };
  const metodos = ["addListener:callback", "removeListener:promise", "removeAllListeners:promise", "checkPermissions:promise",
    "requestPermissions:promise", "register:promise", "unregister:promise", "createChannel:promise", "listChannels:promise",
    "getDeliveredNotifications:promise", "removeDeliveredNotifications:promise", "removeAllDeliveredNotifications:promise", "deleteChannel:promise"];
  let id = 0;
  window.__lanzar = (evento, datos) => a.oyentes.filter((o) => o.evento === evento).forEach((o) => o.cb(datos));
  window.Capacitor = {
    Plugins: {},
    PluginHeaders: [{ name: "PushNotifications", methods: metodos.map((m) => ({ name: m.split(":")[0], rtype: m.split(":")[1] })) }],
    nativePromise(_plugin, metodo, opciones) {
      a.llamadas.push(metodo);
      if (metodo === "checkPermissions") return Promise.resolve({ receive: a.permiso });
      if (metodo === "requestPermissions") { a.permiso = "granted"; return Promise.resolve({ receive: "granted" }); }
      if (metodo === "register") { setTimeout(() => window.__lanzar("registration", { value: a.token }), 50); return Promise.resolve(); }
      if (metodo === "removeListener") { a.oyentes = a.oyentes.filter((o) => o.id !== opciones?.callbackId); return Promise.resolve(); }
      if (metodo === "createChannel") a.canal = opciones;
      return Promise.resolve();
    },
    nativeCallback(_plugin, metodo, opciones, cb) {
      const callbackId = String(++id);
      if (metodo === "addListener") a.oyentes.push({ id: callbackId, evento: opciones.eventName, cb });
      return callbackId;
    },
  };
}

export async function probarAvisosMovil({ apunta, carpeta, secreto }) {
  const G = "avisos";
  const s1 = await sesion("cand-esencial@example.com");
  const s2 = await sesion("cand-gratis@example.com");
  const [yo, otro] = [s1.user.id, s2.user.id];
  const db = new Client({ connectionString: cred("PRUEBAS_DATABASE_URL") });
  await db.connect();
  await db.query(TABLAS);
  const filas = async (endpoint) => (await db.query("SELECT user_id FROM push_subscriptions WHERE endpoint = $1", [endpoint])).rows.map((r) => r.user_id);
  const K = cred("PRUEBAS_SUPABASE_SECRET");
  const rest = (q, init = {}) => fetch(`${SB}/rest/v1/notificaciones${q}`, { ...init, headers: { apikey: K, Authorization: `Bearer ${K}`, "Content-Type": "application/json", ...(init.headers || {}) } });
  const subscribe = (s, body, metodo = "POST") => fetch(`${WEB}/api/push/subscribe`, {
    method: metodo, headers: { Authorization: `Bearer ${s.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  });
  let nav = null;
  try {
    // 1. Firebase de verdad, con el código del servidor tal cual (empaquetado con esbuild).
    // CommonJS y dentro del repositorio: push-sender hace require("web-push").
    const mod = path.join(process.cwd(), "node_modules", ".cache", "banco", "push-sender-prueba.cjs");
    const b = spawnSync(`npx esbuild lib/push-sender.ts --bundle --platform=node --format=cjs --external:web-push --outfile="${mod}" --log-level=error`, { shell: true, encoding: "utf-8" });
    if (b.status !== 0) throw new Error("no se pudo empaquetar lib/push-sender.ts: " + (b.stderr || "").slice(0, 200));
    // Cada carga, de cero: el token de acceso de Google se guarda dentro del módulo.
    const cargar = () => { delete req.cache[mod]; return req(mod); };
    const clave = claveFcm();
    process.env.FCM_CUENTA_SERVICIO = clave;
    const { sendPush } = cargar();
    const aviso = { title: "🐛 Guzzi: prueba del banco", body: "No llega a nadie", url: "/app/gusi" };
    const e1 = await sendPush({ endpoint: "fcm:" + TOKEN_INVENTADO(0), p256dh: "", auth: "" }, aviso).then(() => null, (e) => e);
    apunta(G, "Firebase acepta la clave del servidor (y un token inventado se marca para borrar)",
      !!clave && e1?.statusCode === 410 && /UNREGISTERED|INVALID_ARGUMENT/.test(e1.message), clave ? (e1 ? `${e1.statusCode} · ${e1.message.slice(0, 90)}` : "¡lo aceptó!") : "sin clave en CREDENCIALES");
    // Con una clave rota (otra llave, el mismo correo) no se tiene que borrar a nadie.
    const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const rota = { ...JSON.parse(Buffer.from(clave || "e30=", "base64").toString()), private_key: privateKey.export({ type: "pkcs8", format: "pem" }) };
    process.env.FCM_CUENTA_SERVICIO = Buffer.from(JSON.stringify(rota)).toString("base64");
    const { sendPush: conRota } = cargar();
    const e2 = await conRota({ endpoint: "fcm:" + TOKEN_INVENTADO(0), p256dh: "", auth: "" }, aviso).then(() => null, (e) => e);
    apunta(G, "con la clave rota falla sin borrar suscripciones", !!e2 && e2.statusCode !== 410, e2 ? `${e2.statusCode ?? "sin código"} · ${e2.message.slice(0, 80)}` : "no falló");
    process.env.FCM_CUENTA_SERVICIO = clave;

    // 2. La ruta del token.
    const tA = TOKEN_INVENTADO(1);
    const r1 = await subscribe(s1, { fcm: tA });
    apunta(G, "el token del teléfono se guarda para quien tiene la sesión", r1.ok && (await filas("fcm:" + tA)).join() === yo, `HTTP ${r1.status}`);
    const r2 = await subscribe(s1, { fcm: "<script>" });
    apunta(G, "un token con basura se rechaza", r2.status === 400, `HTTP ${r2.status}`);
    const r3 = await subscribe(s2, { fcm: tA });
    const ahora = await filas("fcm:" + tA);
    apunta(G, "si el teléfono cambia de cuenta, la anterior deja de recibir sus avisos", r3.ok && ahora.length === 1 && ahora[0] === otro, `dueños: ${ahora.length}`);
    await db.query("DELETE FROM push_subscriptions WHERE endpoint LIKE 'fcm:pruebaBanco%'");

    // 3. La app, con el puente nativo de mentira.
    nav = await chromium.launch({ channel: "msedge" });
    const abrir = async (version, permiso, token) => {
      const ctx = await nav.newContext({ viewport: { width: 390, height: 844 }, userAgent: `${UA_ANDROID} BuscayCurra-Android/${version}` });
      await ctx.addCookies(cookies(s1));
      await ctx.addInitScript(puenteFalso, { permiso, token });
      const p = await ctx.newPage();
      await p.goto(`${WEB}/app/gusi`, { waitUntil: "load", timeout: 240000 });
      await p.getByRole("button", { name: "Llamar a Guzzi" }).first().waitFor({ timeout: 120000 });
      return { ctx, p };
    };
    const llamadas = (p) => p.evaluate(() => window.__avisos.llamadas);

    const tB = TOKEN_INVENTADO(2);
    const app = await abrir("1.0.10", "prompt", tB);
    const pregunta = app.p.locator("[data-prueba='pregunta-avisos']");
    const sale = await pregunta.waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
    await app.p.screenshot({ path: path.join(carpeta, "capturas", "avisos-pregunta.png") }).catch(() => {});
    apunta(G, "app 1.0.10: Guzzi pregunta en su chat si te avisa en el móvil", sale, sale ? "sale la pregunta" : "no sale");
    if (sale) {
      await pregunta.getByRole("button", { name: "Sí, avísame" }).click();
      const hecho = await app.p.getByText("En cuanto salga una oferta para ti").waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
      const ll = await llamadas(app.p);
      const canal = await app.p.evaluate(() => window.__avisos.canal);
      await app.p.screenshot({ path: path.join(carpeta, "capturas", "avisos-hecho.png") }).catch(() => {});
      apunta(G, "al decir que sí: permiso, canal «guzzi», token y guardado", hecho && ll.includes("requestPermissions") && ll.includes("register") && canal?.id === "guzzi" && (await filas("fcm:" + tB)).join() === yo,
        `${hecho ? "«¡Hecho!»" : "sin confirmación"} · ${ll.filter((x) => x !== "removeListener").join(", ")}`);
    }
    // Tocar el aviso abre lo que dice.
    await app.p.evaluate(() => window.__lanzar("pushNotificationActionPerformed", { actionId: "tap", notification: { id: "1", data: { url: "/app/guardados" } } }));
    const abre = await app.p.waitForURL(/\/app\/guardados/, { timeout: 30000 }).then(() => true).catch(() => false);
    apunta(G, "tocar el aviso abre lo que dice", abre, app.p.url().replace(WEB, ""));
    await app.ctx.close();

    const tC = TOKEN_INVENTADO(3);
    const dado = await abrir("1.0.10", "granted", tC);
    let guardado = false;
    for (let i = 0; i < 30 && !guardado; i++) { await dado.p.waitForTimeout(500); guardado = (await filas("fcm:" + tC)).join() === yo; }
    const sinPregunta = (await dado.p.locator("[data-prueba='pregunta-avisos']").count()) === 0;
    apunta(G, "con el permiso ya dado se registra solo y no pregunta", guardado && sinPregunta, `guardado: ${guardado} · pregunta: ${!sinPregunta}`);
    await dado.ctx.close();

    const vieja = await abrir("1.0.9", "prompt", TOKEN_INVENTADO(4));
    await vieja.p.waitForTimeout(5000);
    const llV = await llamadas(vieja.p);
    const nada = (await vieja.p.locator("[data-prueba='pregunta-avisos']").count()) === 0 && !llV.some((x) => /register|Permissions/.test(x));
    apunta(G, "app 1.0.9 (sin Firebase): ni pregunta ni pide el token", nada, llV.join(", ") || "ninguna llamada al plugin");
    await vieja.ctx.close();

    // 4. El envío de alertas entero.
    if (!secreto) {
      apunta(G, "envío de alertas: aviso de Guzzi al móvil y la oferta en su chat", false, "la web de pruebas ya estaba abierta (sin secreto): ciérrala y repite");
    } else {
      const tD = TOKEN_INVENTADO(5);
      await db.query(`INSERT INTO "JobListing" (id, title, company, description, sector, city, province, "sourceUrl", "sourceName", "isActive", "createdAt", country)
        VALUES ($1, 'Carretillero/a prueba de avisos', 'Logística Inventada', 'Oferta inventada para el banco de pruebas.', 'OTRO'::"JobSector", 'Tudela, Navarra', 'Navarra', 'https://example.com/oferta', 'PRUEBA_AVISOS', true, now(), 'es')
        ON CONFLICT (id) DO UPDATE SET "isActive" = true, "createdAt" = now()`, [OFERTA]);
      // Sin enviar nunca, va la primera de la tanda (ORDER BY last_sent_at NULLS FIRST).
      await db.query("INSERT INTO job_alerts (user_id, keyword, location) VALUES ($1, 'prueba de avisos', 'Tudela')", [yo]);
      await db.query("INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth) VALUES ($1, $2, '', '')", [yo, "fcm:" + tD]);
      // La zona de la alerta (19 dic 2026): con el código de antes, Málaga (tilde en la oferta),
      // «Burriana, Castellón» y Gijón (sin ofertas nuevas: tira del inventario) no recibían nada.
      for (const [id, ciudad, provincia, dias] of ZONAS) {
        await db.query(`INSERT INTO "JobListing" (id, title, company, description, sector, city, province, "sourceUrl", "sourceName", "isActive", "createdAt", country)
          VALUES ($1, 'Camarero/a prueba de avisos', 'Bar Inventado', 'Oferta inventada para el banco de pruebas.', 'OTRO'::"JobSector", $2, $3, 'https://example.com/oferta', 'PRUEBA_AVISOS', true, now() - make_interval(days => $4), 'es')
          ON CONFLICT (id) DO UPDATE SET "isActive" = true, "createdAt" = now() - make_interval(days => $4), city = $2, province = $3`, [id, ciudad, provincia, dias]);
      }
      for (const lugar of ["Málaga", "Burriana, Castellón", "Gijón"]) {
        await db.query("INSERT INTO job_alerts (user_id, keyword, location) VALUES ($1, 'prueba de avisos', $2)", [otro, lugar]);
      }
      const rs = await fetch(`${WEB}/api/push/send-alerts`, { headers: { Authorization: `Bearer ${secreto}` }, signal: AbortSignal.timeout(240000) });
      const js = await rs.json().catch(() => ({}));
      const borrado = (await filas("fcm:" + tD)).length === 0;
      const campana = await rest(`?user_id=eq.${yo}&tipo=eq.alerta_empleo&select=id,titulo,datos&order=created_at.desc&limit=1`).then((r) => r.json());
      const enCampana = String(campana?.[0]?.datos?.job_ids || "").split(",").includes(OFERTA);
      apunta(G, "envío de alertas: intenta el aviso al móvil por Firebase (token inventado → se borra)", rs.ok && js.procesadas >= 1 && borrado,
        `HTTP ${rs.status} · procesadas ${js.procesadas ?? "?"} · ${borrado ? "token borrado" : "el token SIGUE"}`);
      const nov = await fetch(`${WEB}/api/gusi/novedades`, { headers: { Authorization: `Bearer ${s1.access_token}` } }).then((r) => r.json()).catch(() => ({}));
      const enChat = (nov.jobs || []).some((j) => String(j.id).replace(/^db-/, "") === OFERTA);
      apunta(G, "y la oferta queda en la campanita y en el chat de Guzzi («Mientras no estabas»)", enCampana && enChat,
        `campanita: ${enCampana ? "sí" : "no"} («${campana?.[0]?.titulo || ""}») · chat: ${enChat ? "sí" : "no"}`);
      const avisosOtro = await rest(`?user_id=eq.${otro}&tipo=eq.alerta_empleo&select=datos`).then((r) => r.json());
      const llegan = ZONAS.map(([id, ciudad]) => [ciudad, avisosOtro.some((a) => String(a?.datos?.job_ids || "").split(",").includes(id))]);
      apunta(G, "la oferta llega con tilde (Málaga), con «Ciudad, Provincia» y del inventario (Gijón)", llegan.every(([, si]) => si),
        llegan.map(([c, si]) => `${c}: ${si ? "sí" : "NO"}`).join(" · "));
    }
  } finally {
    await nav?.close();
    await db.query("DELETE FROM push_subscriptions WHERE endpoint LIKE 'fcm:pruebaBanco%'").catch(() => {});
    await db.query("DELETE FROM job_alerts WHERE keyword = 'prueba de avisos'").catch(() => {});
    await db.query("DELETE FROM alert_sent_jobs WHERE job_id LIKE 'prueba-avisos-%'").catch(() => {});
    await db.query(`DELETE FROM "JobListing" WHERE id LIKE 'prueba-avisos-%' AND "sourceName" = 'PRUEBA_AVISOS'`).catch(() => {});
    await rest(`?user_id=in.(${yo},${otro})&tipo=eq.alerta_empleo`, { method: "DELETE" }).catch(() => {});
    await fetch(`${SB}/rest/v1/gusi_conversations?user_id=in.(${yo},${otro})`, { method: "DELETE", headers: { apikey: K, Authorization: `Bearer ${K}` } }).catch(() => {});
    await db.end();
  }
}
