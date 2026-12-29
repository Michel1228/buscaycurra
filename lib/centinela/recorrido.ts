/**
 * lib/centinela/recorrido.ts
 * Cada mañana, el centinela recorre la aplicación COMO UN USUARIO.
 *
 * POR QUÉ. Los fallos de esta semana no los vio ninguna comprobación: todo
 * respondía 200 y cada pieza, por separado, funcionaba. Lo que fallaba era el
 * camino entero que hace una persona: pulsar "Mejorar" y que el formulario no
 * cambie, bajar el CV en el móvil y que salga vacío, pedirle a Guzzi cambiar el
 * CV y que se ponga a hablar de cursos. Michel los encontró usándola.
 *
 * Aquí se repiten esos caminos de punta a punta con una cuenta fija de
 * comprobación (delivered+recorrido@resend.dev: Resend la acepta y no llega a
 * nadie). Si alguno vuelve a romperse, el correo del centinela lo dice esa misma
 * mañana. Coste: dos llamadas a la IA gratuita y un PDF al día.
 *
 * REGLA: cada comprobación nace de un fallo que pasó de verdad, y se ha visto
 * fallar con el código roto antes de darla por buena.
 */
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { execFileSync } from "node:child_process";
import { writeFileSync, unlinkSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { getPool } from "@/lib/db";
import { htmlDelCV } from "@/lib/cv-generator/html-guardado";
import { TABLAS_VPS, TABLAS_SUPABASE } from "@/lib/cuenta/borrar-datos";
import { correoVerificado, correoVerificadoEn } from "@/lib/auth/correo-verificado";
import { todosLosUsuarios } from "@/lib/auth/todos-los-usuarios";

type Anota = (nombre: string, bien: boolean, detalle: string, nacioDe: string) => void;

const BASE = "https://buscaycurra.es";
const CUENTA = "delivered+recorrido@resend.dev";

/** CV ficticio de la cuenta de comprobación. "Recorrido" es lo que se busca en el PDF. */
const CV_PRUEBA = {
  nombre: "Recorrido", apellidos: "Diario", subtitulo: "Camarero",
  telefono: "600 000 000", email: CUENTA, ciudad: "Tudela",
  perfilProfesional: "Camarero con tres años de experiencia en barra y sala.",
  aptitudes: "Atención al cliente, Caja", idiomas: "Español:100",
  experiencia: [{ fechas: "2022 - 2025", puesto: "Camarero", empresa: "Bar Ejemplo", ubicacion: "Tudela", descripcion: "servir mesas\ncobrar en caja" }],
  formacion: [{ titulo: "Graduado en ESO", centro: "Instituto Ejemplo", ubicacion: "Tudela" }],
  templateId: "clasica", accentColor: "#16a34a",
};

/** La cuenta de comprobación existe, con su ficha y su CV, y devuelve una sesión. */
async function prepararCuenta(admin: SupabaseClient): Promise<{ token: string; userId: string }> {
  // todas las páginas: desde el 10 dic 2026 hay más de 1.000 cuentas y esta quedó en la segunda
  let usuario = (await todosLosUsuarios(admin)).find((u) => u.email === CUENTA);
  if (!usuario) {
    const { data, error } = await admin.auth.admin.createUser({
      email: CUENTA, password: randomBytes(24).toString("base64url"), email_confirm: true,
      user_metadata: { full_name: "Recorrido Diario", ciudad: "Tudela" },
      app_metadata: { bienvenida_en: new Date().toISOString(), comprobacion: true, correo_verificado_en: new Date().toISOString() },
    });
    if (error || !data.user) throw new Error("no se pudo crear la cuenta de comprobación: " + error?.message);
    usuario = data.user;
  }
  const userId = usuario.id;
  // Desde el 7 nov 2026 las acciones piden el correo verificado
  // (lib/auth/correo-verificado.ts). Esta cuenta se creó ya confirmada desde el
  // servidor, que no cuenta como verificar: sin la marca, el recorrido daría
  // 403 en todo y una falsa alarma. Es nuestra y su buzón existe (Resend).
  if (!correoVerificado(usuario)) {
    await admin.auth.admin.updateUserById(userId, {
      app_metadata: { ...usuario.app_metadata, correo_verificado_en: new Date().toISOString() },
    });
  }
  // Plan Pro: con el gratuito (3 CVs al día) pasar el centinela varias veces el
  // mismo día agotaba el cupo y daba una falsa alarma en R10 (6 oct 2026). La
  // comprobación "todo plan de pago viene de un pago" ignora las @resend.dev.
  await admin.from("profiles").upsert({ id: userId, email: CUENTA, full_name: "Recorrido Diario", ciudad: "Tudela", plan: "pro", subscription_status: "active" }, { onConflict: "id" });
  const pool = getPool();
  const { rows } = await pool.query(`SELECT 1 FROM user_cvs WHERE user_id = $1 LIMIT 1`, [userId]);
  if (!rows.length) {
    await pool.query(`INSERT INTO user_cvs (user_id, nombre, html, form_data, updated_at) VALUES ($1, 'Mi CV', $2, $3, NOW())`,
      [userId, htmlDelCV(CV_PRUEBA), JSON.stringify(CV_PRUEBA)]);
  }

  const { data: enlace, error: eEnlace } = await admin.auth.admin.generateLink({ type: "magiclink", email: CUENTA });
  if (eEnlace) throw new Error("generateLink: " + eEnlace.message);
  const v = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/verify?token=${enlace.properties.hashed_token}&type=magiclink`,
    { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! }, redirect: "manual" });
  const token = new URLSearchParams((v.headers.get("location") || "").split("#")[1] || "").get("access_token");
  if (!token) throw new Error("no se obtuvo sesión de la cuenta de comprobación");
  return { token, userId };
}

export async function recorridoDeUsuario(anota: Anota): Promise<void> {
  const admin = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

  let sesion: { token: string; userId: string };
  try {
    sesion = await prepararCuenta(admin);
  } catch (e) {
    anota("recorrido de usuario: entrar con la cuenta de comprobación", false, (e as Error).message,
      "2 oct 2026: los fallos de la semana solo se veían recorriendo la app como un usuario");
    return;
  }
  const H = { Authorization: `Bearer ${sesion.token}`, "Content-Type": "application/json" };
  const post = (ruta: string, cuerpo: unknown) =>
    fetch(BASE + ruta, { method: "POST", headers: H, body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(60000) });

  // ── R1. "Mejorar con IA" devuelve un texto mejor, no un error ni lo mismo ──
  try {
    const crudo = "soy camarero llevo tres años en bares";
    const r = await post("/api/cv/mejorar", { cvText: crudo, jobTitle: "Camarero" });
    const d = await r.json().catch(() => ({})) as { cvMejorado?: string; error?: string };
    const texto = (d.cvMejorado || "").trim();
    anota("mejorar el CV con IA reescribe el texto", r.ok && texto.length > crudo.length && texto !== crudo,
      r.ok ? `${texto.length} caracteres a partir de ${crudo.length}` : `HTTP ${r.status}: ${d.error || ""}`,
      "29 sep 2026: con DeepSeek sin saldo, Mejorar mi CV daba error 500 a todo el mundo");
  } catch (e) {
    anota("mejorar el CV con IA reescribe el texto", false, (e as Error).message,
      "29 sep 2026: con DeepSeek sin saldo, Mejorar mi CV daba error 500 a todo el mundo");
  }

  // ── R2. La nota ATS responde con una nota ──
  try {
    const r = await post("/api/cv/ats-score", { titulo: "Camarero", empresa: "Bar Ejemplo", descripcion: "Se busca camarero con experiencia en barra." });
    const d = await r.json().catch(() => ({})) as { score?: unknown; error?: string };
    anota("la nota ATS del CV responde", r.ok && typeof d.score === "number",
      r.ok ? `nota ${d.score}` : `HTTP ${r.status}: ${d.error || ""}`,
      "29 sep 2026: la nota ATS daba error 500 a todo el mundo (DeepSeek sin saldo)");
  } catch (e) {
    anota("la nota ATS del CV responde", false, (e as Error).message, "29 sep 2026: la nota ATS daba error 500 a todo el mundo");
  }

  // ── R3. Guzzi entiende "cambiar mi experiencia" y manda al editor ──
  try {
    const r = await post("/api/gusi/chat", { message: "quiero cambiar mi experiencia de carretillero", history: [] });
    const d = await r.json().catch(() => ({})) as { action?: string; reply?: string };
    anota("Guzzi manda al editor cuando quieres cambiar el CV", r.ok && d.action === "editar_cv" && /\/app\/curriculum/.test(d.reply || ""),
      `acción: ${d.action || "ninguna"}`,
      "2 oct 2026: Guzzi se ponía a buscar cursos de carretillero y prometía editar un PDF que no puede tocar");
  } catch (e) {
    anota("Guzzi manda al editor cuando quieres cambiar el CV", false, (e as Error).message, "2 oct 2026: Guzzi se iba por las ramas");
  }

  // ── R4. El PDF del móvil: sin sesión, varias peticiones, y con los datos dentro ──
  const fichero = `/tmp/recorrido-${Date.now()}.pdf`;
  try {
    const r = await post("/api/cv/pdf-template", { html: htmlDelCV(CV_PRUEBA), paraVisor: true });
    const { id } = await r.json().catch(() => ({})) as { id?: string };
    if (!r.ok || !id) throw new Error(`no se generó el PDF (HTTP ${r.status})`);
    const pedidas: Buffer[] = [];
    // Como el teléfono: el navegador lo abre y el gestor de descargas lo vuelve a pedir, sin sesión.
    for (let i = 0; i < 2; i++) {
      const g = await fetch(`${BASE}/api/cv/pdf-template?id=${encodeURIComponent(id)}`, { signal: AbortSignal.timeout(30000) });
      pedidas.push(Buffer.from(await g.arrayBuffer()));
    }
    const sonPdf = pedidas.every((b) => b.subarray(0, 5).toString() === "%PDF-");
    let conDatos = false;
    if (sonPdf) {
      writeFileSync(fichero, pedidas[1]);
      conDatos = execFileSync("pdftotext", [fichero, "-"], { timeout: 15000 }).toString().includes("Recorrido");
    }
    anota("el CV en PDF del móvil se abre, aguanta dos peticiones y lleva los datos", sonPdf && conDatos,
      !sonPdf ? "alguna de las dos peticiones no devolvió un PDF" : conDatos ? "dos peticiones, PDF con los datos" : "el PDF no lleva los datos",
      "2 oct 2026: en el móvil el PDF daba 'No autorizado' y luego salía vacío al guardarlo");
  } catch (e) {
    anota("el CV en PDF del móvil se abre, aguanta dos peticiones y lleva los datos", false, (e as Error).message,
      "2 oct 2026: en el móvil el PDF daba 'No autorizado' y luego salía vacío al guardarlo");
  } finally {
    try { unlinkSync(fichero); } catch { /* no se llegó a crear */ }
  }

  // ── R5. Ningún CV guardado es texto en bruto ──
  try {
    const { rows } = await getPool().query(`SELECT COUNT(*)::int AS n FROM user_cvs WHERE ltrim(coalesce(html, '')) LIKE '{%'`);
    anota("ningún CV guardado es texto en bruto", rows[0].n === 0, `${rows[0].n} CV con datos en bruto en vez del CV montado`,
      "2 oct 2026: los 52 CV guardados tenían JSON en vez del CV y 'CVs guardados' descargaba eso");
  } catch (e) {
    anota("ningún CV guardado es texto en bruto", false, (e as Error).message, "2 oct 2026: los 52 CV guardados tenían JSON");
  }

  // ── R6. Quien confirma su cuenta recibe la bienvenida (ficha, ciudad, alerta, correo) ──
  try {
    const data = { users: await todosLosUsuarios(admin) };
    const haceUnaSemana = Date.now() - 7 * 86400000;
    // Solo cuentas confirmadas hace más de una hora (da tiempo a que llegue) y de la última semana.
    // Confirmadas = con el correo verificado: desde el 7 nov 2026 se entra sin
    // confirmar y la bienvenida llega al verificar (lib/auth/correo-verificado.ts).
    const recientes = data.users.filter((u) => correoVerificadoEn(u) && !/@resend\.dev$/.test(u.email || "")
      && new Date(u.created_at).getTime() > haceUnaSemana
      && Date.now() - new Date(correoVerificadoEn(u)!).getTime() > 3600000);
    const sin = recientes.filter((u) => !u.app_metadata?.bienvenida_en);
    anota("quien confirma su cuenta recibe la bienvenida", sin.length === 0,
      `${sin.length} de ${recientes.length} cuentas confirmadas esta semana sin bienvenida`,
      "29 sep 2026: la bienvenida se quedaba en 401 y 12 personas se quedaron sin ficha, ciudad, alerta ni correo");
  } catch (e) {
    anota("quien confirma su cuenta recibe la bienvenida", false, (e as Error).message, "29 sep 2026: la bienvenida se quedaba en 401");
  }

  // ── R7. "Eliminar mi cuenta" conoce todas las tablas con datos de personas ──
  // Se compara lo que hay DE VERDAD en las dos bases con la lista del borrado.
  // Si alguien crea una tabla nueva con datos de usuario y no la añade a
  // lib/cuenta/borrar-datos.ts, esto lo dice al día siguiente.
  try {
    const { rows } = await getPool().query(
      `SELECT DISTINCT table_name FROM information_schema.columns
       WHERE table_schema = 'public' AND column_name IN ('user_id', 'userId')`);
    const faltanVps = rows.map((r: { table_name: string }) => r.table_name).filter((t: string) => !(t in TABLAS_VPS));
    const spec = await (await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/`, {
      headers: { apikey: process.env.SUPABASE_SERVICE_ROLE_KEY!, Authorization: `Bearer ${process.env.SUPABASE_SERVICE_ROLE_KEY}` },
    })).json() as { definitions?: Record<string, { properties?: Record<string, unknown> }> };
    const faltanSb = Object.entries(spec.definitions || {})
      .filter(([, d]) => d.properties && ("user_id" in d.properties || "userId" in d.properties))
      .map(([t]) => t).filter((t) => !(t in TABLAS_SUPABASE));
    const faltan = [...faltanVps.map((t: string) => `VPS:${t}`), ...faltanSb.map((t) => `Supabase:${t}`)];
    anota("borrar la cuenta conoce todas las tablas con datos de personas", faltan.length === 0,
      faltan.length ? `sin borrar: ${faltan.join(", ")}` : "todas las tablas con columna de usuario están en la lista",
      "3 oct 2026: borrar la cuenta dejaba conversaciones, entrevistas, cursos, contactos y las fotos públicas");
  } catch (e) {
    anota("borrar la cuenta conoce todas las tablas con datos de personas", false, (e as Error).message,
      "3 oct 2026: borrar la cuenta dejaba datos personales");
  }

  // ── R8. "He olvidado mi contraseña": llega el correo y el enlace vale en OTRO navegador ──
  // Se pide como lo pide la página, se espera el correo en Resend y se abre el
  // enlace desde un cliente nuevo, sin nada guardado (como Gmail en el móvil).
  const nacioR8 = "3 oct 2026: el correo salía en inglés y su enlace solo valía en el navegador donde se pidió";
  try {
    const r = await fetch(BASE + "/api/auth/recuperar", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: CUENTA }), signal: AbortSignal.timeout(30000),
    });
    let bien = false;
    let detalle = `la página de recuperar respondió HTTP ${r.status}`;
    if (r.ok) {
      const HR = { Authorization: `Bearer ${process.env.RESEND_API_KEY}` };
      const fecha = (s: string) => new Date(s.replace(" ", "T").replace(/\+00$/, "Z")).getTime();
      let enlace = "";
      for (let i = 0; i < 8 && !enlace; i++) {
        await new Promise((ok) => setTimeout(ok, 5000));
        const lista = await (await fetch("https://api.resend.com/emails?limit=20", { headers: HR })).json() as
          { data?: Array<{ id: string; to?: string[]; subject?: string; created_at: string }> };
        const correo = (lista.data || []).find((e) => e.to?.[0] === CUENTA
          && e.subject === "Cambia tu contraseña de BuscayCurra" && Date.now() - fecha(e.created_at) < 300000);
        if (correo) {
          const d = await (await fetch(`https://api.resend.com/emails/${correo.id}`, { headers: HR })).json() as { html?: string };
          enlace = (d.html || "").match(/href="([^"]*token_hash=[^"]*)"/)?.[1]?.replace(/&amp;/g, "&") || "sin-enlace";
        }
      }
      const tokenHash = enlace && enlace !== "sin-enlace" ? new URL(enlace).searchParams.get("token_hash") : null;
      if (!enlace) detalle = "el correo no ha llegado a Resend en 40 segundos";
      else if (!tokenHash) detalle = "el correo ha llegado sin enlace para cambiar la contraseña";
      else {
        const limpio = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
          { auth: { persistSession: false, autoRefreshToken: false } });
        const v = await limpio.auth.verifyOtp({ token_hash: tokenHash, type: "recovery" });
        bien = !v.error && !!v.data.session;
        detalle = bien ? "el correo llega y su enlace abre la cuenta en un navegador nuevo" : `el enlace no vale: ${v.error?.message}`;
        if (v.data.session) await limpio.auth.signOut({ scope: "local" }).catch(() => {});
      }
    }
    anota("he olvidado mi contraseña: llega el correo y el enlace funciona", bien, detalle, nacioR8);
  } catch (e) {
    anota("he olvidado mi contraseña: llega el correo y el enlace funciona", false, (e as Error).message, nacioR8);
  }

  // ── R10. Guzzi envía el CV a un correo: propuesta, "sí" y queda en la cola ──
  // El envío desde Guzzi no funcionó nunca en producción: llamaba al propio
  // servidor en localhost y el servidor solo escuchaba en la IP del contenedor
  // ("fetch failed"). Las pruebas del código pasaban; solo se veía usándolo.
  // Un correo de prueba distinto en CADA pasada: la espera de 15 días es por
  // correo, y con uno por día, pasar el centinela dos veces el mismo día daba
  // una falsa alarma ("ya enviaste tu CV hace menos de 15 días", 6 oct 2026).
  const nacioR10 = "4 oct 2026: Guzzi no sabía enviar a un correo y, por debajo, ningún envío desde el chat llegaba a salir";
  try {
    const destino = `delivered+recorrido-envio-${Date.now()}@resend.dev`;
    const historia: Array<{ role: string; text: string }> = [];
    const decir = async (message: string) => {
      historia.push({ role: "user", text: message });
      const r = await post("/api/gusi/chat", { message, history: historia });
      const d = await r.json().catch(() => ({})) as { reply?: string; action?: string };
      historia.push({ role: "gusi", text: d.reply || "" });
      return d;
    };
    const p1 = await decir(`manda mi currículum a la empresa Recorrido Diario, correo ${destino}, para el puesto de camarero`);
    const p2 = p1.action === "enviar_correo" ? await decir("sí, envíalo") : p1;
    anota("Guzzi envía el CV a un correo que le das", p2.action === "cv_enviado",
      p2.action === "cv_enviado" ? "propuesta, confirmación y envío en cola" : `se quedó en "${p2.action}": ${(p2.reply || "").slice(0, 120)}`,
      nacioR10);
  } catch (e) {
    anota("Guzzi envía el CV a un correo que le das", false, (e as Error).message, nacioR10);
  }

  // ── R9. Con la clave pública ninguna tabla con datos de personas devuelve filas ──
  // La clave pública va en el JavaScript de la web: cualquiera la tiene. Las
  // tablas se crean a mano en el panel de Supabase, y una tabla nueva sin RLS
  // quedaría abierta sin que nadie se enterase. Comprobado el 3 oct 2026: de 22,
  // solo "ofertas" (pública a propósito) devuelve filas.
  const nacioR9 = "3 oct 2026: la auditoría de seguridad no podía saber desde el código qué tablas tenían RLS";
  try {
    const URL_SB = process.env.NEXT_PUBLIC_SUPABASE_URL!, SR = process.env.SUPABASE_SERVICE_ROLE_KEY!, ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const PUBLICAS = new Set(["ofertas"]);
    const spec = await (await fetch(`${URL_SB}/rest/v1/`, { headers: { apikey: SR, Authorization: `Bearer ${SR}` } })).json() as
      { definitions?: Record<string, { properties?: Record<string, { description?: string }> }> };
    const abiertas: string[] = [];
    for (const t of Object.keys(spec.definitions || {}).filter((x) => !PUBLICAS.has(x))) {
      const r = await fetch(`${URL_SB}/rest/v1/${t}?select=*&limit=1`, { headers: { apikey: ANON, Authorization: `Bearer ${ANON}` } });
      const filas = await r.json().catch(() => null);
      if (r.ok && Array.isArray(filas) && filas.length) abiertas.push(t);
    }
    anota("con la clave pública no se lee ninguna tabla con datos de personas", abiertas.length === 0,
      abiertas.length ? `se pueden leer sin sesión: ${abiertas.join(", ")}` : `${Object.keys(spec.definitions || {}).length} tablas, todas cerradas salvo las públicas`,
      nacioR9);

    // Y tampoco se escribe. Se intenta meter una fila con la clave primaria a null, que
    // nunca se puede guardar: 42501 = la para el permiso; otra cosa = habría entrado.
    const escribibles: string[] = [];
    for (const [t, def] of Object.entries(spec.definitions || {})) {
      const claves = Object.entries(def.properties || {}).filter(([, p]) => (p.description || "").includes("<pk/>")).map(([c]) => c);
      if (!claves.length) continue;
      const r = await fetch(`${URL_SB}/rest/v1/${t}`, {
        method: "POST", headers: { apikey: ANON, Authorization: `Bearer ${ANON}`, "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify(Object.fromEntries(claves.map((c) => [c, null]))),
      });
      const j = await r.json().catch(() => null) as { code?: string } | null;
      if (j?.code !== "42501") escribibles.push(t);
    }
    anota("con la clave pública no se escribe en ninguna tabla", escribibles.length === 0,
      escribibles.length ? `aceptan filas sin sesión: ${escribibles.join(", ")}` : "todas rechazan la escritura",
      "29 dic 2026: ofertas y notificaciones aceptaban filas de cualquiera y aquí solo se miraba la lectura");
  } catch (e) {
    anota("con la clave pública no se lee ninguna tabla con datos de personas", false, (e as Error).message, nacioR9);
  }

  await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/logout?scope=local`, {
    method: "POST", headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: `Bearer ${sesion.token}` },
  }).catch(() => {});
}
