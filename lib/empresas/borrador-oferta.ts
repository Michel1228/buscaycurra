/**
 * La ficha de una oferta que Guzzi redacta con la empresa (Guzzi Empresas, 17 dic 2026).
 *
 * Aquí está lo que no depende de la IA: los campos, qué falta, qué se pregunta,
 * qué no se puede pedir en una oferta y cómo se pasa la ficha al formulario de
 * /empresas/publicar. La llamada al modelo está en /api/empresas/oferta-guzzi.
 *
 * Reglas del encargo (Escritorio\Auditoria Guzzi Empresas 17-12\AUDITORIA.md, paso 1):
 * - no se inventa salario, jornada ni acreditaciones: si faltan, «sin indicar»;
 * - lo último que corrige la empresa manda, campo a campo;
 * - requisitos y preferencias van separados;
 * - nada se guarda hasta que la empresa pulsa el botón del formulario.
 */

export const SECTORES_OFERTA = [
  "Hostelería y turismo", "Construcción", "Tecnología", "Sanidad",
  "Comercio", "Logística", "Educación", "Limpieza", "Industria",
  "Finanzas", "Marketing", "Otro",
] as const;

export const JORNADAS_OFERTA = ["Completa", "Parcial", "Por horas", "Remoto", "Híbrido"] as const;

export interface BorradorOferta {
  puesto: string | null;
  municipio: string | null;
  sector: string | null;
  jornada: string | null;
  horario: string | null;
  salario: string | null;
  tareas: string[];
  incorporacion: string | null;
  requisitos: string[];
  preferencias: string[];
  /** La empresa ha dicho que no hace falta nada (experiencia, carné…): así no se le vuelve a preguntar. */
  sinRequisitos: boolean;
}

export const BORRADOR_VACIO: BorradorOferta = {
  puesto: null, municipio: null, sector: null, jornada: null, horario: null, salario: null,
  tareas: [], incorporacion: null, requisitos: [], preferencias: [], sinRequisitos: false,
};

type Campo = keyof BorradorOferta;
const TEXTOS: Campo[] = ["puesto", "municipio", "horario", "salario", "incorporacion"];
const LISTAS: Campo[] = ["tareas", "requisitos", "preferencias"];

/** Lo que hace falta para que un candidato sepa si le encaja. Salario y jornada pueden quedar «sin indicar». */
const vacio = (v: unknown) => v === null || v === undefined || (Array.isArray(v) ? v.length === 0 : String(v).trim() === "");
const PREGUNTA_REQUISITOS = "¿Hace falta experiencia, carné o algún curso? Dime qué es imprescindible y qué solo se valora; si no hace falta nada, dímelo también.";
const BASICAS: [Campo, string][] = [
  ["puesto", "¿Qué puesto es? Por ejemplo: mozo de almacén, camarera de sala…"],
  ["municipio", "¿En qué municipio o centro de trabajo es?"],
];
const RESTO: [Campo, string][] = [
  ["horario", "¿Qué horario o turnos tiene? Si hay hora de entrada, dímela."],
  ["tareas", "¿Qué tareas hará en el día a día?"],
  ["incorporacion", "¿Cuándo se incorpora?"],
];

/**
 * Lo que aún falta por preguntar, en orden: primero el puesto y el sitio, luego
 * las dudas concretas que ha visto Guzzi y después el resto. Lo de requisitos
 * no se repite si Guzzi ya lo pregunta a su manera.
 */
export function preguntasQueFaltan(b: BorradorOferta, dudas: string[] = []): string[] {
  const faltan = (lista: [Campo, string][]) => lista.filter(([c]) => vacio(b[c])).map(([, p]) => p);
  const sinRequisitosAun = !b.sinRequisitos && b.requisitos.length === 0 && b.preferencias.length === 0;
  const yaLoPregunta = dudas.some((d) => /imprescindible|se valora|requisito/i.test(d));
  return [...faltan(BASICAS), ...dudas, ...faltan(RESTO), ...(sinRequisitosAun && !yaLoPregunta ? [PREGUNTA_REQUISITOS] : [])];
}

// ── Lo que no se puede pedir en una oferta ────────────────────────────────
// La edad, el sexo, el aspecto, el origen, la familia o la salud no son
// requisitos de un puesto: si la empresa los dice, no pasan a la ficha y se le
// explica por qué. «Mayor de edad» y el permiso de trabajo sí se pueden pedir.
const sinTildes = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

const NO_SE_PIDE: [string, RegExp][] = [
  ["la edad", /\bmenor(es)? de \d+|\bde \d{2} a \d{2} anos|\bentre \d{2} y \d{2} anos|\bmaximo \d{2} anos|\bhasta \d{2} anos|\bedad\b|\bjoven(es)?\b|\bmenor(es)? de \d{2}\b/],
  ["el sexo", /\b(chica|chico|chicas|chicos|mujer|mujeres|hombre|hombres|varon|varones|senorita|femenin[oa]|masculin[oa])\b/],
  // «Trabajos en altura» o «esfuerzo físico» sí son del puesto: no se tocan.
  ["el aspecto", /buena presencia|\bguap[oa]s?\b|\bdelgad[oa]s?\b|\baltura minima\b|\bestatura\b/],
  ["el origen o la nacionalidad", /nacionalidad|\bespanol(a|es|as)? de origen|\borigen\b|\braza\b|\betnia\b/],
  ["la familia o el estado civil", /sin hijos|sin cargas|\bsolter[oa]s?\b|\bcasad[oa]s?\b|embaraz|estado civil/],
  ["la salud", /sin discapacidad|buena salud|sin enfermedad|sin bajas/],
  ["la religión o la ideología", /religi|ideologi|sindica|partido politico/],
];

/** De qué discrimina un requisito, o null si se puede pedir. */
export function noSePuedePedir(texto: string): string | null {
  const t = sinTildes(texto);
  if (/\bmayor(es)? de edad\b|\bmayor(es)? de 18\b/.test(t) && !/\bmenor|\bjoven|\bmaximo|\bhasta \d{2}|\bentre \d{2}/.test(t)) return null;
  for (const [tema, re] of NO_SE_PIDE) if (re.test(t)) return tema;
  return null;
}

/**
 * Aplica lo que ha cambiado sobre la ficha: cada campo que llega sustituye al
 * anterior (la última corrección manda), recortado y sin lo que no se puede pedir.
 */
export function aplicarCambios(
  actual: BorradorOferta,
  cambios: Record<string, unknown>,
): { borrador: BorradorOferta; cambiados: Campo[]; quitados: { texto: string; tema: string }[] } {
  const borrador: BorradorOferta = { ...BORRADOR_VACIO, ...actual };
  const cambiados: Campo[] = [];
  const quitados: { texto: string; tema: string }[] = [];

  for (const c of TEXTOS) {
    if (!(c in cambios)) continue;
    const v = cambios[c];
    const limpio = typeof v === "string" ? v.trim().slice(0, 200) : null;
    (borrador[c] as string | null) = limpio || null;
    cambiados.push(c);
  }
  if ("sector" in cambios) {
    const s = String(cambios.sector || "");
    borrador.sector = (SECTORES_OFERTA as readonly string[]).includes(s) ? s : null;
    cambiados.push("sector");
  }
  if ("jornada" in cambios) {
    const j = String(cambios.jornada || "");
    borrador.jornada = (JORNADAS_OFERTA as readonly string[]).includes(j) ? j : null;
    cambiados.push("jornada");
  }
  if ("sinRequisitos" in cambios) {
    borrador.sinRequisitos = cambios.sinRequisitos === true;
    cambiados.push("sinRequisitos");
  }
  for (const c of LISTAS) {
    if (!(c in cambios)) continue;
    const v = cambios[c];
    const lista = (Array.isArray(v) ? v : [])
      .filter((x): x is string => typeof x === "string" && x.trim() !== "")
      .map((x) => x.trim().slice(0, 160))
      .slice(0, 8);
    const buenos: string[] = [];
    for (const x of lista) {
      const tema = c === "tareas" ? null : noSePuedePedir(x);
      if (tema) quitados.push({ texto: x, tema });
      else buenos.push(x);
    }
    (borrador[c] as string[]) = buenos;
    cambiados.push(c);
  }
  return { borrador, cambiados, quitados };
}

/** Normaliza lo que llega del navegador: solo los campos conocidos y con su forma. */
export function borradorDe(x: unknown): BorradorOferta {
  if (!x || typeof x !== "object") return { ...BORRADOR_VACIO };
  return aplicarCambios(BORRADOR_VACIO, x as Record<string, unknown>).borrador;
}

/** Los textos del formulario de /empresas/publicar que salen de la ficha. */
export function camposDelFormulario(b: BorradorOferta): {
  titulo: string; ciudad: string; sector: string; jornada: string; salario: string; descripcion: string; requisitos: string;
} {
  const descripcion = [
    b.tareas.length ? `Tareas:\n${b.tareas.map((t) => `- ${t}`).join("\n")}` : "",
    b.horario ? `Horario: ${b.horario}` : "",
    b.incorporacion ? `Incorporación: ${b.incorporacion}` : "",
  ].filter(Boolean).join("\n\n");
  const requisitos = [
    b.requisitos.length ? `Imprescindible:\n${b.requisitos.map((t) => `- ${t}`).join("\n")}` : "",
    b.preferencias.length ? `Se valora:\n${b.preferencias.map((t) => `- ${t}`).join("\n")}` : "",
    b.sinRequisitos && !b.requisitos.length ? "Sin requisitos previos." : "",
  ].filter(Boolean).join("\n\n");
  return {
    titulo: b.puesto || "", ciudad: b.municipio || "", sector: b.sector || "", jornada: b.jornada || "",
    salario: b.salario || "", descripcion, requisitos,
  };
}
