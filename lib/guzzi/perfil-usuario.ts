/**
 * lib/guzzi/perfil-usuario.ts — Lo que Guzzi sabe de la persona con la que habla (19 dic 2026).
 *
 * Michel: «le digo "lee mi currículum, que sabes a lo que me he dedicado" y me
 * responde "no tengo acceso a ello". Eso es imposible: Guzzi es tu asistente en
 * toda regla». En la llamada no le llegaba NADA de la persona, y en el chat solo
 * cinco líneas (nombre, ciudad, último puesto, última empresa y aptitudes).
 *
 * Como los asistentes grandes (Meta AI con su memoria, Career Scout de Indeed con el
 * perfil, el CV y lo que haces en la app): Guzzi ve el CV entero y lo que la persona
 * hace en BuscayCurra —sus alertas, los CV que ha mandado, lo que ha guardado y las
 * ofertas que le hemos avisado—, en el chat y en la llamada.
 *
 * Lo justo para buscar trabajo: nunca el teléfono, el correo, los apellidos ni la foto.
 * Cada consulta va por su lado y si una falla (o la tabla no existe, como en la base
 * de pruebas) se sigue sin ella: Guzzi contesta igual con lo que haya.
 */
import { getPool } from "@/lib/db";
import { puestosDelCv } from "@/lib/job-search/puestos-del-cv";

type Cv = Record<string, unknown>;

const corta = (v: unknown, n: number): string => {
  const t = String(v ?? "").replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t;
};

/**
 * Los textos libres pueden llevar el correo o el teléfono escritos dentro («llámame al 6…»): se
 * quitan, porque a la persona le decimos que no se los pasamos a la IA (aviso de la llamada y
 * /privacidad). Solo en los textos: en las fechas, «01.2014-03.2015» parecería un teléfono.
 */
const sinContacto = (v: unknown): string => String(v ?? "")
  .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, "")
  .replace(/\+?\d(?:[ .-]?\d){8,}/g, "");

/** Una lista del CV, venga como venga: «a, b; c», ["a", "b"] o [{ idioma, nivel }]. */
function lista(v: unknown): string[] {
  if (Array.isArray(v)) {
    return v.map((x) => (x && typeof x === "object"
      ? Object.values(x as Record<string, unknown>).filter((y) => typeof y === "string" && y.trim()).join(" ")
      : String(x ?? ""))).map((s) => s.replace(/[:\s]+$/, "").trim()).filter(Boolean);
  }
  return String(v ?? "").split(/[,;\n·•]+/).map((s) => s.replace(/[:\s]+$/, "").trim()).filter(Boolean);
}

/** El año más reciente que aparece en las fechas («2014-2015» → 2015, «2019-actualidad» → 9999). */
function anyo(fechas: unknown): number {
  const f = String(fechas ?? "");
  if (/actual|hoy|presente|now/i.test(f)) return 9999;
  const m = f.match(/\d{4}/g);
  return m ? Number(m[m.length - 1]) : 0;
}

/**
 * El CV en texto, para el modelo. Sin dependencias de servidor: se prueba en el sello
 * con un CV inventado. Vacío si el CV no dice nada.
 */
export function textoDelCv(cv: unknown): string {
  if (!cv || typeof cv !== "object") return "";
  const c = cv as Cv;
  const lineas: string[] = [];
  const nombre = corta(c.nombre ?? c.full_name, 40);
  if (nombre) lineas.push(`Nombre: ${nombre}`);
  const ciudad = corta(c.ciudad ?? c.location, 60);
  if (ciudad) lineas.push(`Vive en: ${ciudad}`);
  const titulo = corta(c.subtitulo ?? c.puesto, 120);
  if (titulo) lineas.push(`Se presenta como: ${titulo}`);
  const sobre = corta(sinContacto(c.perfilProfesional ?? c.resumen), 350);
  if (sobre) lineas.push(`Cómo se describe: ${sobre}`);

  const exp = c.experiencia ?? c.experience;
  if (Array.isArray(exp) && exp.length) {
    const ordenada = [...exp].filter((e) => e && typeof e === "object")
      .sort((a, b) => anyo((b as Cv).fechas) - anyo((a as Cv).fechas)).slice(0, 8) as Cv[];
    lineas.push("Experiencia (de lo más reciente a lo más antiguo):");
    for (const e of ordenada) {
      const partes = [corta(e.fechas, 30), corta(e.puesto, 90), corta(e.empresa, 60), corta(e.ubicacion, 40)].filter(Boolean);
      const que = corta(sinContacto(e.descripcion), 160);
      lineas.push(`- ${partes.join(" · ")}${que ? ` — ${que}` : ""}`);
    }
  } else if (typeof exp === "string" && exp.trim()) {
    lineas.push(`Experiencia: ${corta(sinContacto(exp), 600)}`);
  }

  const form = c.formacion ?? c.education;
  const estudios = Array.isArray(form)
    ? form.filter((f) => f && typeof f === "object").map((f) => {
      const x = f as Cv;
      const donde = [corta(x.centro, 50), corta(x.ubicacion, 30)].filter(Boolean).join(", ");
      return `${corta(x.titulo, 80)}${donde ? ` (${donde})` : ""}`;
    }).filter((s) => !s.startsWith(" ("))
    : lista(form);
  if (estudios.length) lineas.push(`Formación y cursos: ${estudios.slice(0, 10).join("; ")}`);

  const idiomas = lista(c.idiomas ?? c.languages);
  if (idiomas.length) lineas.push(`Idiomas: ${idiomas.slice(0, 6).join(", ")}`);
  const aptitudes = lista(c.aptitudes ?? c.habilidades ?? c.skills);
  if (aptitudes.length) lineas.push(`Aptitudes: ${aptitudes.slice(0, 10).join(", ")}`);
  const carnes = lista(c.carnets ?? c.carnes ?? c.permisoConducir);
  if (carnes.length) lineas.push(`Carnés: ${carnes.slice(0, 6).join(", ")}`);

  const puestos = puestosDelCv(cv);
  if (puestos.length) lineas.push(`Puestos que salen de su CV (para buscar ofertas): ${puestos.slice(0, 5).join(", ")}`);
  return lineas.join("\n");
}

/**
 * El CV más reciente de la persona: el del editor (user_cvs) o, si no tiene, el de la
 * tabla antigua "CV", pasado a la misma forma. null si no hay o si falla la base.
 */
export async function cvDeUsuario(userId: string): Promise<Cv | null> {
  const pool = getPool();
  try {
    const { rows } = await pool.query("SELECT form_data FROM user_cvs WHERE user_id = $1 ORDER BY updated_at DESC LIMIT 1", [userId]);
    const fd = rows[0]?.form_data;
    if (fd && typeof fd === "object" && Object.keys(fd).length) return fd as Cv;
  } catch { /* sin tabla o sin base: se mira la otra */ }
  // La tabla antigua no tiene columna formData: antes se pedía esa columna y fallaba siempre,
  // así que a quien solo tenía este CV Guzzi no le conocía (7 personas el 19 dic 2026).
  try {
    const { rows } = await pool.query(
      `SELECT "fullName", city, "targetPosition", summary, experience, education, skills, languages
         FROM "CV" WHERE "userId" = $1 ORDER BY "updatedAt" DESC LIMIT 1`, [userId]);
    const r = rows[0];
    if (!r) return null;
    const json = (v: unknown) => { if (typeof v !== "string") return v; try { return JSON.parse(v); } catch { return v; } };
    return {
      nombre: String(r.fullName || "").split(" ")[0], ciudad: r.city, subtitulo: r.targetPosition,
      perfilProfesional: r.summary, experiencia: json(r.experience), formacion: json(r.education),
      aptitudes: json(r.skills), idiomas: json(r.languages),
    };
  } catch { return null; }
}

const fecha = (d: unknown) => (d ? new Date(d as string).toLocaleDateString("es-ES", { day: "numeric", month: "short", timeZone: "Europe/Madrid" }) : "");

/** Lo que hace en BuscayCurra: alertas, CV enviados, guardadas y ofertas que le hemos avisado. */
export async function actividadDeUsuario(userId: string): Promise<string> {
  const pool = getPool();
  const consulta = async <T,>(sql: string): Promise<T[]> => {
    try { return (await pool.query(sql, [userId])).rows as T[]; } catch { return []; }
  };
  const [alertas, envios, total, guardadas, avisadas] = await Promise.all([
    consulta<{ keyword: string | null; location: string | null }>(
      "SELECT keyword, location FROM job_alerts WHERE user_id = $1 AND active ORDER BY created_at DESC LIMIT 5"),
    consulta<{ company_name: string | null; job_title: string | null; estado: string | null; sent_at: string | null }>(
      "SELECT company_name, job_title, estado, sent_at FROM cv_sends WHERE user_id = $1 ORDER BY sent_at DESC NULLS LAST LIMIT 5"),
    consulta<{ n: string }>("SELECT count(*) AS n FROM cv_sends WHERE user_id = $1"),
    consulta<{ title: string; city: string | null }>(
      `SELECT j.title, j.city FROM saved_jobs s JOIN "JobListing" j ON j.id = s.job_id::text
        WHERE s.user_id = $1 ORDER BY s.created_at DESC LIMIT 5`),
    consulta<{ title: string; company: string | null; city: string | null; sent_at: string }>(
      `SELECT j.title, j.company, j.city, a.sent_at FROM alert_sent_jobs a JOIN "JobListing" j ON j.id = a.job_id::text
        WHERE a.user_id = $1 AND a.sent_at > now() - interval '7 days' ORDER BY a.sent_at DESC LIMIT 5`),
  ]);
  const lineas: string[] = [];
  if (alertas.length) {
    lineas.push(`Alertas de empleo activas: ${alertas.map((a) => `${corta(a.keyword, 40) || "lo de su CV"}${a.location ? ` en ${corta(a.location, 40)}` : ""}`).join("; ")}`);
  }
  const n = Number(total[0]?.n ?? 0);
  if (n) {
    lineas.push(`CV que ha enviado con BuscayCurra: ${n} en total. Los últimos:`);
    for (const e of envios) lineas.push(`- ${[fecha(e.sent_at), corta(e.job_title, 60), corta(e.company_name, 60), corta(e.estado, 20)].filter(Boolean).join(" · ")}`);
  }
  if (guardadas.length) lineas.push(`Ofertas que tiene guardadas: ${guardadas.map((g) => `${corta(g.title, 60)}${g.city ? ` (${corta(g.city, 30)})` : ""}`).join("; ")}`);
  if (avisadas.length) {
    lineas.push("Ofertas que le hemos avisado esta semana:");
    for (const a of avisadas) lineas.push(`- ${[fecha(a.sent_at), corta(a.title, 60), corta(a.company, 50), corta(a.city, 30)].filter(Boolean).join(" · ")}`);
  }
  return lineas.join("\n");
}

export interface PerfilGuzzi {
  cv: Cv | null;
  /** El nombre de pila, para saludar. */
  nombre: string;
  /** El bloque entero para las instrucciones del modelo (vacío si no sabemos nada). */
  texto: string;
}

/**
 * Todo junto, listo para las instrucciones. `cv`: si ya se ha leído, para no leerlo
 * dos veces (undefined = leerlo aquí).
 */
export async function perfilParaGuzzi(userId: string, cv?: Cv | null): Promise<PerfilGuzzi> {
  const elCv = cv === undefined ? await cvDeUsuario(userId) : cv;
  const [delCv, actividad] = [textoDelCv(elCv), await actividadDeUsuario(userId).catch(() => "")];
  const nombre = corta(elCv?.nombre, 40).split(" ")[0] || "";
  if (!delCv && !actividad) {
    return { cv: elCv, nombre, texto: "--- LO QUE SABES DE ESTA PERSONA ---\nTodavía no ha subido su CV a BuscayCurra ni ha usado nada más. Si te pide algo de su CV, dile que lo suba con el clip del chat o en «Mi currículum» y en un minuto lo tienes.\n" };
  }
  const texto = "--- LO QUE SABES DE ESTA PERSONA (su CV y su cuenta en BuscayCurra) ---\n"
    + (delCv ? `${delCv}\n` : "Todavía no ha subido su CV.\n")
    + (actividad ? `${actividad}\n` : "")
    + "--- FIN ---\n"
    + "Tienes acceso a todo esto: es su CV y lo que hace en BuscayCurra. Nunca digas que no tienes acceso a su CV ni le preguntes lo que ya está aquí. "
    + "Si te pide que leas su CV o te pregunta a qué se ha dedicado, contéstale con estos datos. "
    + "Si quiere trabajo y no dice de qué, propón lo de su experiencia. No tienes su teléfono, su correo ni su dirección: no los inventes.\n";
  return { cv: elCv, nombre, texto };
}
