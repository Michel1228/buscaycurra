/**
 * lib/guzzi/saber.ts — Los datos de verdad que Guzzi necesita para contestar.
 *
 * POR QUÉ (22 dic 2026). Michel le preguntó en la llamada «dime los derechos que tengo»
 * y «¿qué sueldo de media tiene un camarero en Navarra?», y le dijo que no lo sabía: a la
 * llamada solo le llegaban las ofertas, y el chat iba con cifras escritas a mano que se
 * quedan viejas. Aquí se junta lo que toca a cada pregunta, y lo usan LOS DOS:
 * - sueldos: media del INE por oficio y comunidad (lib/salarios/oficial), neto y mínimos;
 * - leyes: el artículo en vigor, leído en el BOE (lib/guzzi/leyes);
 * - la aplicación: qué hay, dónde está, planes y precios.
 */
import minimos from "@/public/data/salarios-minimos.json";
import { GRUPOS_FUNCIONES } from "@/lib/funciones";
import { asuntoLegal, leyParaPregunta, SUELDO_EN_LA_OFERTA } from "@/lib/guzzi/leyes";
import { detectarPais } from "@/lib/guzzi/paises-detect";
import { DIAS_PRUEBA, LIMITS, RESUMEN_PLAN_EMPRESA } from "@/lib/plan-limits";
import { netoEspana } from "@/lib/salarios/neto";
import { oficioEnTexto, comunidadEnTexto, sueldoOficial } from "@/lib/salarios/oficial";
import { SMI_ANIO, SMI_ANUAL, SMI_MES_14 } from "@/lib/salarios/smi";

const llano = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const eur = (n: number) => `${Math.round(n).toLocaleString("es-ES", { useGrouping: true })} €`;
const aDiez = (n: number) => Math.round(n / 10) * 10;

export interface Contexto {
  /** Lo último que ha escrito la persona: «¿y en Navarra?» se entiende con lo de antes. */
  anteriores?: string[];
  /** Su puesto y su ciudad según el CV, para «¿cuánto debería cobrar yo?». */
  puestoCv?: string;
  ciudadCv?: string;
  /** Código del país donde está, si no es España. */
  pais?: string;
}

/** «¿Y en Madrid?», «¿y si es mi abuela?»: sigue con lo de antes. */
const sigueConLoDeAntes = (t: string) => t.length <= 60 && /^\W*(y|pero|entonces)\b/.test(t);

/** En mayúsculas; «ES» si nombra una comunidad o no dice país y está en España. */
const paisDe = (mensaje: string, ctx: Contexto) =>
  (detectarPais(mensaje)?.codigo || (comunidadEnTexto(mensaje) ? "ES" : ctx.pais) || "ES").toUpperCase();

const PREGUNTA_SUELDO = /sueldo|salari|\bcobr|\bgan(o|a|an|ar|aria)\b|cuanto (se )?(paga|cobra|gana)|\bpagan\b|\bnomina\b|\bbrut|\bnet[oa]s?\b|limpi[oa]s? al mes/;

/** «24.000 brutos», «1.300 limpios al mes», «24k»: la cantidad, y si es neta y mensual. */
function cantidad(t: string): { anual: number; esNeta: boolean; pagas: number } | null {
  if (!/\bbrut|\bnet[oa]s?\b|\blimpi/.test(t)) return null;
  const m = t.match(/(\d{1,3}(?:[.\s]\d{3})+|\d+)(?:,\d+)?\s*(k\b|mil\b)?/);
  if (!m) return null;
  const n = Number(m[1].replace(/[.\s]/g, "")) * (m[2] ? 1000 : 1);
  if (n < 400 || n > 500000) return null;
  const pagas = /14 pagas|catorce pagas|pagas extra/.test(t) ? 14 : 12;
  // De menos de 7.000 € se entiende que es al mes.
  const anual = n < 7000 ? n * pagas : n;
  const esNeta = new RegExp(`${m[0].trim().replace(/[.\s]/g, "\\$&")}\\s*(€|euros?)?\\s*(al mes |al ano |mensuales |anuales )?(net|limpi)`).test(t);
  return { anual, esNeta, pagas };
}

function textoNeto(t: string): string {
  const c = cantidad(t);
  if (!c) return "";
  let bruto = c.anual;
  if (c.esNeta) {
    // De neto a bruto: se busca el bruto que deja ese neto.
    let bajo = c.anual, alto = c.anual * 2.2;
    for (let i = 0; i < 40; i++) { const medio = (bajo + alto) / 2; if (netoEspana(medio).neto < c.anual) bajo = medio; else alto = medio; }
    bruto = alto;
  }
  const n = netoEspana(bruto);
  return `BRUTO Y NETO: ${eur(bruto)} brutos al año son unos ${eur(n.neto)} netos al año: ${eur(n.neto / 12)} al mes en 12 pagas o ${eur(n.neto / 14)} en 14 (IRPF ${(100 * n.irpf / bruto).toLocaleString("es-ES", { maximumFractionDigits: 1 })} % y Seguridad Social 6,5 %). Calculado para una persona sola, sin hijos y con contrato indefinido; con hijos se paga menos IRPF, y en Navarra y País Vasco cambia un poco porque tienen hacienda propia.`;
}

function textoSueldo(mensaje: string, ctx: Contexto): string {
  const t = llano(mensaje);
  const antes = (ctx.anteriores || []).join(" ");
  if (!PREGUNTA_SUELDO.test(t) && !(sigueConLoDeAntes(t) && PREGUNTA_SUELDO.test(llano(antes)))) return "";
  const pais = paisDe(mensaje, ctx);
  if (pais !== "ES") {
    const m = (minimos.paises as Record<string, { salarioMinimo: number; moneda: string; nota?: string }>)[pais === "GB" ? "UK" : pais];
    return m ? `SUELDOS FUERA (${pais}): salario mínimo de ${m.salarioMinimo.toLocaleString("es-ES", { useGrouping: true })} ${m.moneda} brutos al mes${m.nota ? ` (${m.nota})` : ""}. Lo que pagan en cada oficio y país, en el comparador de salarios: /app/salarios.` : "";
  }
  const neto = textoNeto(t);
  if (neto) return neto;

  // El oficio: el que dice, el de lo que venía hablando o, si pregunta por él, el de su CV.
  const oficio = [mensaje, antes, ctx.puestoCv || ""].find((x) => oficioEnTexto(x));
  if (!oficio) return "";
  const lugar = [mensaje, antes, ctx.ciudadCv || ""].find((x) => comunidadEnTexto(x)) || "";
  const s = sueldoOficial(oficio, lugar);
  if (!s) return "";
  const n = netoEspana(s.anual);
  return `SUELDO MEDIO de ${s.grupo}${s.comunidad ? ` en ${s.comunidad}` : " en España"}: unos ${eur(s.anual)} brutos al año a jornada completa, que son ${eur(aDiez(s.anual / 12))} brutos al mes en 12 pagas (${eur(aDiez(s.anual / 14))} en 14) y unos ${eur(aDiez(n.neto / 12))} netos al mes en 12.${s.comunidad ? ` En toda España, ${eur(s.anualEspana)} al año.` : ""}${s.enElMinimo ? " En este oficio se cobra alrededor del salario mínimo." : ""}${s.matiz ? ` ${s.matiz}` : ""}
De dónde sale: Encuesta de Estructura Salarial del INE (${s.anio}, lo último publicado), llevada por BuscayCurra al oficio y a la comunidad. Es una media: quien empieza cobra menos, y con antigüedad, noches o festivos, más. A media jornada, la mitad.
Suelo legal: el salario mínimo de ${SMI_ANIO}, ${eur(SMI_MES_14)} al mes en 14 pagas (${eur(SMI_ANUAL)} al año).
Lo exacto para su empresa está en la tabla salarial de su convenio (cambia por provincia): se busca en https://expinterweb.mites.gob.es/regcon/pub/consultaPublicaEstatal
Dile la cifra lo primero, con naturalidad y como media.`;
}

const PLANES = () => {
  const l = LIMITS;
  const linea = (p: "free" | "esencial" | "pro") => `${l[p].guzziMaxConsultasDia} consultas a Guzzi y ${l[p].enviosCVDia} envíos de CV al día (${l[p].enviosCVSemana} a la semana), ${l[p].camaraMaxUsos} fotos al mes, ${l[p].entrevistasSemana === null ? "ensayos de entrevista sin límite" : `${l[p].entrevistasSemana} ensayos de entrevista a la semana`}, ${l[p].cvConIAGratis} CV con IA`;
  return `PLANES Y PRECIOS DE BUSCAYCURRA
- Gratis, 0 €: ${linea("free")}.
- Esencial, 2,99 € al mes (unos diez céntimos al día): ${linea("esencial")}, y la carta personalizada para cada empresa.
- Pro, 9,99 € al mes: ${linea("pro")}, y la carta personalizada.
- Empresa, 49,99 € al mes, para quien contrata: ${RESUMEN_PLAN_EMPRESA}.
Esencial y Pro tienen ${DIAS_PRUEBA} días gratis la primera vez. Sin permanencia: se cambia o se cancela en /app/perfil?tab=plan. Detalle: /precios.`;
};

/** Lo que existe y no está en la página pública de funciones. */
const MAS_FUNCIONES = [
  ["Cartas de referencia", "Sube la carta de un jefe anterior y la persona que la firmó la confirma desde el correo de la empresa: sale como verificada en el CV. Por cada carta confirmada, 5 envíos extra (como mucho dos cartas premiadas).", "/app/curriculum"],
  ["Tutoriales en vídeo", "Vídeos cortos que enseñan a usar la aplicación.", "/tutoriales"],
  ["Mi plan y mi cuenta", "Cambiar o cancelar el plan, la contraseña y los datos.", "/app/perfil"],
  ["Ayuda y contacto", "Las dudas más comunes, y cómo hablar con una persona del equipo o poner una reclamación.", "/app/ayuda"],
];

const FUNCIONES = [...GRUPOS_FUNCIONES.flatMap((g) => g.funciones.map((f) => [f.titulo, f.descripcion, f.ruta])), ...MAS_FUNCIONES];

/** Dónde está cada cosa: siempre va, para que no invente rutas. */
export const MAPA_APP = `DÓNDE ESTÁ CADA COSA EN BUSCAYCURRA (no inventes otras rutas; la web es buscaycurra.es)\n${FUNCIONES.map(([t, , r]) => `${t}: ${r}`).join(" · ")}`;

const palabras = (s: string) => llano(s).match(/[a-z]{4,}/g) || [];
const VACIAS = new Set("para como donde cuando puedo quiero tengo hacer esta este esto trabajo empresa empresas buscaycurra guzzi aplicacion pagina cada todo todas todos sobre desde hasta mejor algo alguna algun alguien pero porque".split(" "));

/** Cómo funcionan las partes de la aplicación por las que pregunta (como mucho tres). */
function textoFunciones(mensaje: string): string {
  const suyas = palabras(mensaje).filter((p) => !VACIAS.has(p)).map((p) => p.slice(0, 5));
  if (!suyas.length) return "";
  const elegidas = FUNCIONES
    .map((f) => ({ f, n: suyas.filter((p) => llano(f[0]).includes(p)).length * 2 + suyas.filter((p) => llano(f[1]).includes(p)).length }))
    .filter((x) => x.n >= 2).sort((a, b) => b.n - a.n).slice(0, 3);
  return elegidas.length ? `CÓMO FUNCIONA EN BUSCAYCURRA\n${elegidas.map(({ f }) => `- ${f[0]} (${f[2]}): ${f[1]}`).join("\n")}` : "";
}

/** Los convenios no tienen datos abiertos: no se inventan sus cifras, se dice dónde está el texto. */
const CONVENIOS = `CONVENIOS COLECTIVOS
- No tienes las tablas de ningún convenio: no digas cifras suyas ni lo que «suele» poner. Di en una frase lo que no puede empeorar la ley y dónde está el texto.
- Todos están en el registro oficial del Ministerio de Trabajo (REGCON), buscando por sector y provincia: https://expinterweb.mites.gob.es/regcon/pub/consultaPublica
- Cuál es el suyo viene en el contrato y suele venir en la nómina. Desde el 19/11/2026 también tiene que decirlo la oferta.`;

/**
 * Si no contesta ninguna IA, los datos tal cual, sin lo que es para el modelo. Antes salía el
 * saludo («¡Hola! Soy Guzzi…») a quien había preguntado por sus días de permiso (22 dic 2026).
 */
export function datosSinIA(saber: string): string {
  let queda = 1500;
  const lineas = saber.split("\n\nCÓMO FUNCIONA EN BUSCAYCURRA")[0].split("\n")
    .filter((l) => l.trim() && !/^(-{4}|Si pregunta por esto|Dile la cifra|- No tienes las tablas)/.test(l))
    .filter((l) => (queda -= l.length) > 0);
  return `Ahora mismo no puedo explicártelo con calma, pero esto es lo que hay:\n\n${lineas.join("\n")}`;
}

const PREGUNTA_PLAN = /\bplan(es)?\b(?! de)|\besencial\b|\bpro\b|suscri|cuota|(cuanto (cuesta|vale|cobrais)|precio|pagar|gratis).{0,30}(app|aplicacion|buscaycurra|guzzi|esto|servicio)|(app|aplicacion|buscaycurra|guzzi).{0,30}(cuesta|vale|precio|gratis|pagar)|semana gratis|dias gratis/;

/**
 * ¿Pregunta por un sueldo, una ley o los planes, y no por ofertas? Entonces lo contesta la IA
 * con estos datos: «¿me puede la empresa obligar a trabajar en festivo?» se iba a buscar ofertas.
 */
export function pideDatos(mensaje: string): boolean {
  const t = llano(mensaje || "");
  if (SUELDO_EN_LA_OFERTA.test(t) && !/\bbuscame\b|\b(envia|manda)/.test(t)) return true;
  if (/\bbusc|\bofertas?\b|(trabajo|curro|empleo|puesto) de\b|vacantes?\b|\b(envia|manda)/.test(t)) return false;
  return PREGUNTA_SUELDO.test(t) || PREGUNTA_PLAN.test(t) || !!asuntoLegal(mensaje);
}

/**
 * Lo que hay que saber para contestar a este mensaje, o "" si no pide datos.
 * Nunca lanza: si algo falla, falta ese trozo y Guzzi contesta con el resto.
 */
export async function saberParaPregunta(mensaje: string, ctx: Contexto = {}): Promise<string> {
  const t = llano(mensaje || "");
  const ultimo = (ctx.anteriores || []).at(-1) || "";
  const conLoDeAntes = sigueConLoDeAntes(t) && !asuntoLegal(mensaje) ? `${ultimo} ${mensaje}` : mensaje;
  const ley = paisDe(mensaje, ctx) === "ES" ? await leyParaPregunta(conLoDeAntes).catch(() => "") : "";
  return [
    textoSueldo(mensaje, ctx),
    ley,
    /\bconvenios?\b/.test(t) && paisDe(mensaje, ctx) === "ES" ? CONVENIOS : "",
    PREGUNTA_PLAN.test(t) ? PLANES() : "",
    textoFunciones(mensaje),
  ].filter(Boolean).join("\n\n");
}
