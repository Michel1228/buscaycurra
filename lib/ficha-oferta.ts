/**
 * lib/ficha-oferta.ts — Lo que la ficha de una oferta no debe enseñar tal cual.
 *
 * POR QUÉ (17 dic 2026, contraste del informe de ChatGPT). Dos cosas que vio
 * cualquiera que abriera ciertas fichas, comprobadas en la base:
 *
 * 1. Sueldos imposibles de Adzuna España: una beca a «93.600 €» (650 €/mes
 *    multiplicado por 144), un mozo a «55.000-85.000 €». La tarjeta ya los
 *    escondía (components/JobCard.tsx, sueldoCreible); la ficha los enseñaba.
 *    Ahora la ficha aplica la misma regla y dice que se consulte el original.
 *
 * 2. Descripciones de otro puesto: 86 ofertas de mozo o carretillero llevaban
 *    el texto de un ingeniero de blockchain. La ficha lo avisa cuando la
 *    descripción no comparte ninguna palabra con el título Y además nombra
 *    otro puesto («is looking for a… Ingeniero de Blockchain», o empieza por
 *    otro título). Solo lo primero no basta: casi todas las descripciones son
 *    trozos de ~500 caracteres que a menudo solo presentan la empresa, y
 *    avisaba en el 11 % de una muestra de 500 fichas. Con las dos cosas, en el
 *    1,2 %, y todas de otro puesto de verdad.
 *
 * No se borra ni se cambia nada en la base: solo cómo se enseña.
 */

import { sueldoCreible } from "@/lib/sueldo-visible";

/** Textos que no son un sueldo («Ver en oferta», «Consultar»…). */
const NO_ES_SUELDO = /^(ver en oferta|consultar|a convenir|no especificado|n\/?d|-)$/i;

/** De Adzuna España y con una cifra que nadie cobra: no se enseña la cifra. */
export function sueldoDudoso(salario: string | null | undefined, fuente: string | null | undefined): boolean {
  const t = (salario || "").trim();
  if (!t || NO_ES_SUELDO.test(t) || !/\d/.test(t)) return false;
  return /^ADZUNA_ES$/i.test((fuente || "").trim()) && sueldoCreible(t) === null;
}

export const TEXTO_SUELDO_DUDOSO = "Sueldo: consúltalo en la oferta original";
export const AVISO_DESCRIPCION = "Esta descripción no parece de este puesto: compruébala en la oferta original.";

// Palabras del título que no dicen de qué es el puesto.
const VACIAS = new Set([
  "de", "del", "la", "las", "el", "los", "y", "e", "o", "u", "a", "en", "con", "para", "por", "sin", "un", "una",
  "al", "se", "su", "sus", "the", "and", "of", "for", "to", "in", "with", "at", "or",
  "oferta", "empleo", "trabajo", "puesto", "jornada", "completa", "parcial", "media", "turno", "turnos",
  "tarde", "tardes", "manana", "mananas", "noche", "noches", "fin", "fines", "semana", "urgente", "incorporacion",
  "inmediata", "contrato", "indefinido", "temporal", "zona", "h", "hm", "mf", "fm", "job", "position",
]);

function plano(s: string): string {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Raíces de las palabras con contenido del título: «Mozo/a de almacén» → mozo, almac. */
function raicesDelTitulo(titulo: string): string[] {
  const limpio = plano(titulo)
    .replace(/\([^)]*\)/g, " ")          // «(Faster Empleo)»: la empresa
    .replace(/\/(as?|os?|es)\b/g, " ");  // «mozo/a», «camarero/as»
  const palabras = limpio.split(/[^a-zñ]+/).filter((p) => p.length >= 3 && !VACIAS.has(p));
  return [...new Set(palabras.map((p) => p.slice(0, 5)))];
}

// Lo que va detrás de «buscamos», «looking for»… y no es un puesto.
const NO_SON_PUESTO = new Set((
  "a an the un una unos unas el la los las de del and y e o or our nuestro nuestra nuestros " +
  "talented driven motivated passionate dynamic experienced skilled highly new enthusiastic proactive " +
  "motivado motivada motivados dinamico dinamica dinamicos nuevo nueva nuevos nuevas joven jovenes gran great best mejor mejores " +
  "personas persona personal talento talentos gente profesionales profesional candidatos candidato candidata candidatas " +
  "perfil perfiles plantilla equipo people individuals individual someone somebody talent staff team teams member members " +
  "colaboradores colaborador colaboradora incorporaciones incorporacion you alguien trabajadores trabajador trabajadora " +
  "empleados empleado empleada partner partners socio socios clientes cliente client clients"
).split(" "));

const VERBO_DE_BUSCAR = /\b(?:looking for|seeks?|seeking|is hiring|are hiring|hiring an?|buscamos|busca|necesitamos|necesita|precisamos|precisa|selecciona|seleccionamos|incorporar a|incorporamos a)\s+((?:[\p{L}\/-]+\s*){1,7})/giu;
const FIN_DEL_PUESTO = /^(to|para|que|who|with|con|in|en|that|which)$/i;

/** ¿La descripción nombra un puesto? «…is looking for a talented Ingeniero de Blockchain to join…», «Corporate Sales Engineer - German…». */
function nombraUnPuesto(descripcion: string): boolean {
  const d = descripcion.replace(/\s+/g, " ").trim();
  for (const m of Array.from(d.matchAll(VERBO_DE_BUSCAR))) {
    const palabras = m[1].split(/\s+/);
    const fin = palabras.findIndex((p) => FIN_DEL_PUESTO.test(p));
    const trozo = (fin >= 0 ? palabras.slice(0, fin) : palabras).map((p) => plano(p).replace(/[^a-zñ\/-]/g, ""));
    if (trozo.some((p) => p.length >= 3 && !NO_SON_PUESTO.has(p.replace(/\/.*$/, "")))) return true;
  }
  // Empieza por otro título, de 2 a 6 palabras con mayúscula, y luego « - », « – » o « (».
  return /^(?:[A-ZÁÉÍÓÚÑ][\p{L}&\/.-]*\s){1,5}[A-ZÁÉÍÓÚÑ][\p{L}&\/.-]*\s+[-–(]/u.test(d.slice(0, 80));
}

/**
 * ¿La descripción es de otro puesto? Solo cuando hay texto de sobra para
 * juzgarlo, no aparece NINGUNA raíz ni sigla del título y la descripción
 * nombra un puesto. Se equivoca hacia el lado de no avisar.
 */
export function descripcionDeOtroPuesto(titulo: string | null | undefined, descripcion: string | null | undefined): boolean {
  const original = descripcion || "";
  const d = plano(original);
  if (d.replace(/\s+/g, " ").trim().length < 200) return false;
  const raices = raicesDelTitulo(titulo || "");
  if (!raices.length || raices.some((r) => d.includes(r))) return false;
  // Siglas del título («AI», «PRL», «HVAC»): cuentan como palabra del puesto.
  const siglas = (titulo || "").match(/\b[A-Z]{2,5}\b/g) || [];
  if (siglas.some((s) => new RegExp(`\\b${s}\\b`).test(original))) return false;
  return nombraUnPuesto(original);
}
