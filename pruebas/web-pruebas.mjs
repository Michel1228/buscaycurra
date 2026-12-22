// La web de PRUEBAS en este ordenador (http://localhost:3100), contra el Supabase y la base
// de pruebas: nada de lo que se haga aquí toca producción ni manda correos ni cobra.
//
// - Las claves salen de CREDENCIALES\supabase-pruebas.txt (fuera del repositorio, que es público).
// - La llamada con Guzzi va encendida para todos (GUZZI_LLAMADA_PILOTO=*). La clave de voz es
//   la gratuita de HUBI, que se lee del almacén de Windows y solo vive en memoria.
// - Si ya hay una web en el 3100 con la llamada encendida, se usa esa.
import { readFileSync, createWriteStream, mkdirSync } from "node:fs";
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import path from "node:path";

export const WEB = "http://localhost:3100";
const CRED = "C:/Users/miche/OneDrive/Escritorio/CREDENCIALES/supabase-pruebas.txt";
const PYTHON = "C:/Users/miche/HubiData/venv/Scripts/python.exe";
const PRODUCCION = "ojesordjedovnpyxspxi";

const texto = readFileSync(CRED, "utf-8");
export const cred = (k) => {
  const v = (texto.match(new RegExp(`^${k}=(.*)$`, "m"))?.[1] || "").trim();
  if (!v) throw new Error(`Falta ${k} en ${CRED}`);
  return v;
};
export const SB = cred("PRUEBAS_SUPABASE_URL");
export const PUB = cred("PRUEBAS_SUPABASE_PUBLISHABLE");
export const REF = cred("PRUEBAS_SUPABASE_REF");
if (!SB.includes(REF) || SB.includes(PRODUCCION)) throw new Error("Esto no es el Supabase de pruebas: paro.");

/** Sesión de una cuenta inventada de pruebas (cand-gratis@, cand-esencial@… example.com). */
export async function sesion(email) {
  const r = await fetch(`${SB}/auth/v1/token?grant_type=password`, {
    method: "POST", headers: { apikey: PUB, "Content-Type": "application/json" },
    body: JSON.stringify({ email, password: cred("PRUEBAS_CLAVE_CUENTAS") }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error(`Sin sesión para ${email}`);
  return j;
}

/** Las cookies de sesión de Supabase para el navegador de pruebas. */
export function cookies(s) {
  const valor = "base64-" + Buffer.from(JSON.stringify(s)).toString("base64url");
  const nombre = `sb-${REF}-auth-token`;
  const trozos = [];
  for (let i = 0; i < valor.length; i += 3180) trozos.push(valor.slice(i, i + 3180));
  return trozos.length === 1 ? [{ name: nombre, value: valor, url: WEB }] : trozos.map((x, i) => ({ name: `${nombre}.${i}`, value: x, url: WEB }));
}

// La IA del chat en pruebas: la clave GRATUITA de Groq del fichero de credenciales (solo en
// memoria). Sin ella Guzzi contesta con frases fijas y no se puede probar lo que sabe.
function claveGroq() {
  try { return readFileSync("C:/Users/miche/OneDrive/Escritorio/CREDENCIALES/todas_las_credenciales.txt", "utf-8").match(/gsk_[A-Za-z0-9]{20,}/)?.[0] || ""; }
  catch { return ""; }
}

// Los avisos en el móvil: la cuenta de servicio de Firebase del fichero de credenciales, en
// base64 como en producción (lib/push-nativo.ts). En pruebas solo llega a tokens inventados.
export function claveFcm() {
  try { return readFileSync("C:/Users/miche/OneDrive/Escritorio/CREDENCIALES/firebase-buscaycurra-app-fcm.json").toString("base64"); }
  catch { return ""; }
}

function claveVoz() {
  const r = spawnSync(PYTHON, ["-I", "-c", "import keyring,sys; sys.stdout.write(keyring.get_password('HUBI','hubi_google') or '')"], { encoding: "utf-8" });
  return (r.stdout || "").trim();
}

async function llamadaEncendida(s) {
  try {
    const r = await fetch(`${WEB}/api/gusi/llamada`, { headers: { Authorization: `Bearer ${s.access_token}` }, signal: AbortSignal.timeout(180000) });
    return (await r.json()).activo === true;
  } catch { return null; }
}

/**
 * Deja la web de pruebas lista. Devuelve { parar, secreto }: para la web solo si la ha arrancado
 * ella. `secreto` es su ADMIN_SECRET (nuevo en cada arranque, para las rutas de sincronización);
 * si la web ya estaba abierta no se sabe y va vacío. `carpeta` es donde va su registro.
 */
export async function asegurarWebPruebas(carpeta) {
  const s = await sesion("cand-esencial@example.com");
  const ya = await llamadaEncendida(s);
  if (ya === true) return { parar: () => {}, nueva: false, secreto: "" };
  if (ya === false) throw new Error("Ya hay una web en el 3100 pero sin la llamada encendida. Ciérrala y vuelve a probar.");

  const clave = claveVoz();
  if (!clave) throw new Error("No encuentro la clave de voz de HUBI en el almacén de Windows (HUBI / hubi_google).");
  const secreto = randomBytes(16).toString("hex");
  const env = {
    ...process.env,
    NEXT_PUBLIC_SUPABASE_URL: SB,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: PUB,
    SUPABASE_SERVICE_ROLE_KEY: cred("PRUEBAS_SUPABASE_SECRET"),
    DATABASE_URL: cred("PRUEBAS_DATABASE_URL"),
    RESEND_API_KEY: "placeholder",
    STRIPE_SECRET_KEY: "sk_test_placeholder_pruebas",
    STRIPE_WEBHOOK_SECRET: "whsec_placeholder_pruebas",
    WHATSAPP_ACCESS_TOKEN: "placeholder",
    GOOGLE_PLACES_API_KEY: "placeholder",
    ADMIN_EMAILS: "admin-pruebas@example.com",
    NEXT_PUBLIC_ADMIN_EMAIL: "admin-pruebas@example.com",
    BYC_ENTORNO: "pruebas",
    ADMIN_SECRET: secreto,
    ALERTS_SECRET: secreto,
    FCM_CUENTA_SERVICIO: claveFcm(),
    GUZZI_LLAMADA: "1",
    GUZZI_LLAMADA_PILOTO: "*",
    GEMINI_API_KEY_VOZ: clave,
    GROQ_API_KEY: claveGroq(),
    // Aquí no hay Redis: con una puerta cerrada falla al momento; con el nombre del de producción,
    // cada consulta esperaba varios segundos a la DNS.
    REDIS_URL: "redis://127.0.0.1:1",
  };
  delete env.PGPORT; delete env.PGHOST;
  mkdirSync(carpeta, { recursive: true });
  const log = createWriteStream(path.join(carpeta, "web-pruebas.log"), { flags: "w" });
  const p = spawn("npx", ["next", "dev", "-p", "3100"], { env, shell: true, stdio: ["ignore", "pipe", "pipe"] });
  p.stdout.pipe(log); p.stderr.pipe(log);
  const parar = () => { try { spawnSync("taskkill", ["/pid", String(p.pid), "/T", "/F"], { stdio: "ignore" }); } catch { /* ya parada */ } };
  // La primera vez compila: puede tardar un par de minutos.
  const limite = Date.now() + 5 * 60_000;
  while (Date.now() < limite) {
    await new Promise((ok) => setTimeout(ok, 3000));
    if (p.exitCode !== null) throw new Error(`La web de pruebas no arranca (mira ${path.join(carpeta, "web-pruebas.log")})`);
    if (await llamadaEncendida(s)) return { parar, nueva: true, secreto };
  }
  parar();
  throw new Error("La web de pruebas no ha arrancado en 5 minutos.");
}
