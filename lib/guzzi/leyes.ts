/**
 * lib/guzzi/leyes.ts — Los derechos laborales, leídos en el BOE cuando preguntan.
 *
 * POR QUÉ (22 dic 2026). A Michel, preguntando «dime los derechos que tengo», Guzzi
 * le contestó que consultara a un experto. Y lo que sabía de memoria estaba viejo:
 * decía 2 días por fallecimiento y 16 semanas por nacimiento, y desde el 26 nov 2026
 * son 10 días laborables y 20 semanas. Solo en octubre y noviembre de 2026 cambiaron
 * cuatro reales decretos-ley, así que apuntarlo a mano no vale: se lee el artículo en
 * la API abierta del BOE (texto consolidado), que contesta en unas décimas, y se guarda
 * en memoria 12 h. Si el BOE no responde, sirve lo último leído.
 */

const NORMAS = {
  ET: { id: "BOE-A-2015-11430", nombre: "Estatuto de los Trabajadores" },
  LGSS: { id: "BOE-A-2015-11724", nombre: "Ley General de la Seguridad Social" },
  TELE: { id: "BOE-A-2021-11472", nombre: "Ley de Trabajo a Distancia" },
  EMPLEO: { id: "BOE-A-2023-5365", nombre: "Ley de Empleo" },
} as const;
type Norma = keyof typeof NORMAS;

interface Articulo { /** Norma que dio la redacción de hoy. */ cambio: string; vigor: string; parrafos: string[] }

/** Un trozo de artículo: `apartados` («3» = del «3.» al «4.») y, dentro, los párrafos que cumplen `solo`. */
interface Trozo { norma: Norma; art: string; apartados?: string; solo?: RegExp }

const et = (art: string, apartados?: string, solo?: RegExp): Trozo => ({ norma: "ET", art, apartados, solo });
const ss = (art: string, apartados?: string, solo?: RegExp): Trozo => ({ norma: "LGSS", art, apartados, solo });

export const SUELDO_EN_LA_OFERTA = /(obliga|tiene[ns]? que|deben?|pueden?|legal|ley|por que no).{0,40}(pon\w+|dec\w+|publicar|indicar|llevar|dar|aparec\w+|sal\w+).{0,25}(sueldo|salario).{0,30}(oferta|anuncio)|(oferta|anuncio)s?.{0,40}(sin|no (pone|dice|lleva|trae|sale|aparece)\w*).{0,12}(sueldo|salario)|(pregunt|ped|pid|exig)\w*.{0,30}(cuanto (cobr|gan)|(sueldo|salario|nomina)s? (anterior|actual|de antes))/;

/** Se prueba contra el mensaje sin tildes y en minúsculas. En orden: lo concreto, antes. */
const ASUNTOS: Array<{ cuando: RegExp; trozos: Trozo[] }> = [
  // Desde el 19 nov 2026 la oferta tiene que llevar el sueldo, y no pueden preguntar cuánto cobrabas.
  { cuando: SUELDO_EN_LA_OFERTA, trozos: [{ norma: "EMPLEO", art: "a5", solo: /^g\)/ }] },
  { cuando: /fallec|defuncion|\bduelo\b|entierro|funeral|(muert|muri|muere).{0,30}(padre|madre|herman[oa]|abuel[oa]|hij[oa]|mujer|marido|pareja|suegr[oa]|familiar|ti[oa]|prim[oa])|(padre|madre|herman[oa]|abuel[oa]|hij[oa]|mujer|marido|pareja|suegr[oa]|familiar|ti[oa]|prim[oa]).{0,30}(muert|muri|muere)/, trozos: [et("a37", "3", /^3\.|^b bis|cuatro semanas/)] },
  { cuando: /hospitaliz|cirug|enfermedad grave|(ingres|opera|hospital|accidente).{0,30}\b(padre|madre|herman[oa]|abuel[oa]|hij[oa]|mujer|marido|pareja|suegr[oa]|familiar|ti[oa]|prim[oa])\b|\b(padre|madre|herman[oa]|abuel[oa]|hij[oa]|mujer|marido|pareja|suegr[oa]|familiar|ti[oa]|prim[oa])\b.{0,30}(ingres|opera|hospital|enferm|accidente)/, trozos: [et("a37", "3", /^3\.|^b\)/), et("a37", "9")] },
  { cuando: /paternidad|maternidad|(?<!fecha de )nacimiento|dar a luz|\bparto\b|(voy|vamos) a (ser|tener) (padre|madre|un hijo|un bebe)|permiso parental/, trozos: [et("a48", "4", /^4\.|monoparental|^[abc]\)|es individual/)] },
  { cuando: /embaraz/, trozos: [et("a48", "4", /^4\.|monoparental|^[abc]\)/), et("a55", "5", /embaraz/), et("a37", "3", /^f\)/)] },
  { cuando: /lactancia/, trozos: [et("a37", "4")] },
  { cuando: /(me caso|casarme|\bboda\b|matrimonio|pareja de hecho|mudanza|mudarme|traslado de (casa|domicilio))/, trozos: [et("a37", "3", /^3\.|^a\)|^c\)/)] },
  { cuando: /reduc\w+ (de |la |mi )?jornada|guarda legal|jornada reducida|conciliar|conciliacion|adaptar (la|mi) jornada/, trozos: [et("a37", "6", /^6\.|^Tendrá el mismo/), et("a34", "8", /^8\.|doce años|por escrito/)] },
  { cuando: /permisos?\b(?! (de|para) (trabaj|condu|resid|estancia))|dias (libres|por)|(ir|voy|cita|consulta).{0,12}medic[oa]|emergencia familiar|faltar al trabajo/, trozos: [et("a37", "3", /^3\.|^(a|b|b bis|c|d)\)/), et("a37", "9")] },
  { cuando: /vacacion/, trozos: [et("a38")] },
  { cuando: /festivo|descanso|dia libre|librar|cuantos dias seguidos/, trozos: [et("a37", "1"), et("a37", "2", /^2\./), et("a34", "3", /doce horas/), et("a34", "4", /^4\./)] },
  { cuando: /horas extra|hora extra|horas de mas/, trozos: [et("a35", undefined, /^[1-5]\./), et("a34", "9", /^9\.|cuatro años/)] },
  { cuando: /horas complementarias|tiempo parcial|media jornada/, trozos: [et("a12", "4", /^c\)|^d\)/), et("a12", "5")] },
  { cuando: /cambi\w+ (de |el |mi |los |las |me )*(horario|turno|condicion|sueldo|jornada)|modificacion sustancial|baj\w+ (el|mi) sueldo/, trozos: [et("a41", "1", /^1\.|^[a-f]\)/), et("a41", "3"), et("a34", "2", /preaviso/)] },
  { cuando: /jornada (maxima|laboral|diaria|semanal)|\b(mi|la) jornada|horario|fichar|fichaje|\bturnos\b|cuantas horas/, trozos: [et("a34", "1"), et("a34", "3"), et("a34", "4", /^4\./), et("a34", "9", /^9\.|cuatro años/)] },
  { cuando: /periodo de prueba|a prueba|prueba (de|dura)/, trozos: [et("a14")] },
  { cuando: /no me (ha |han )?(pag|ingres)|sin pagar|impago|me deben|atraso|retras\w+ (en )?(el |la )?(pago|nomina|sueldo)|cobrar (tarde|mal)/, trozos: [et("a29", "1", /^1\./), et("a29", "3"), et("a50", undefined, /^1\.|^b\)|retraso|^2\./), et("a59", "1", /^1\./), et("a59", "2")] },
  { cuando: /decir (lo que|cuanto) (cobro|gano)|hablar de (mi |los )?(sueldo|salario)|mismo (sueldo|trabajo)|cobra mas que yo|igualdad (salarial|retributiva)/, trozos: [et("a28", "1"), et("a28", undefined, /revelar|divulgar|confidencial|nul[ao]s? /)] },
  { cuando: /(dos|otro|segundo) (trabajo|empleo)|pluriempleo|exclusividad|competencia desleal|no competencia/, trozos: [et("a21")] },
  { cuando: /finiquito/, trozos: [et("a49", "2"), et("a38", "1")] },
  { cuando: /dejar (el|mi) (trabajo|curro|empleo)|irme (de la empresa|del trabajo)|dimi(tir|sion)|baja voluntaria|preaviso|despedirme/, trozos: [et("a49", "1", /^d\)|quince días/), ss("a267", "2", /^2\.|cesen volunt/)] },
  { cuando: /despido (objetivo|colectivo)|causas (economicas|objetivas)|\bere\b/, trozos: [et("a53", "1"), et("a52")] },
  { cuando: /(?<!\bme )despido|despid(en|ieron|an)|despedi(r|do|da|dos|das|eron)\b|me (han )?echa(n|do|ron|r)\b|indemniza|improcedente/, trozos: [et("a56", "1"), et("a55", "1", /^1\./), et("a53", "1", /^[abc]\)/), et("a59", "4")] },
  { cuando: /(contrato|eventual).{0,12}temporal|encaden|fijo.discontinuo|hac\w+ (fij[oa]|indefinid[oa])|(acaba|termina|vence|fin).{0,8}(el |del |mi |de )contrato/, trozos: [et("a15", "1", /^1\./), et("a15", "2", /^2\.|seis meses|noventa/), et("a15", "5"), et("a49", "1", /^c\)/)] },
  { cuando: /sin contrato|contrato (por )?escrito|no me (han )?(dan|dado|hecho) (el |de )?(contrato|alta)|en negro|sin (dar de )?alta/, trozos: [et("a8", "1"), et("a8", "2"), et("a8", "5")] },
  { cuando: /subsidio|se me (ha )?(acaba|acabado|termina) el paro|ayuda (de|para) (mayores|parados)/, trozos: [ss("a274", "1"), ss("a277", undefined, /duraci|meses/)] },
  { cuando: /\bparo\b|desempleo|prestacion|\bsepe\b/, trozos: [ss("a266", undefined, /^Para tener|^[be]\)/), ss("a269", "1", /^1\.|cotización/), ss("a270", "2"), ss("a268", "1", /^1\./)] },
  { cuando: /(?<!dar(me|se|te)? de )\bbaja\b(?! voluntaria)|incapacidad temporal|(estoy|pongo|puse) (mal|enferm[oa]|mala|malo)\b/, trozos: [ss("a173", "1", /^1\.|enfermedad común/)] },
  { cuando: /teletrabaj|trabajo a distancia|desde casa/, trozos: [{ norma: "TELE", art: "a1" }, { norma: "TELE", art: "a5", apartados: "1" }, { norma: "TELE", art: "a7", solo: /^[ab]\)/ }] },
  { cuando: /acoso|discrimin|me tratan mal|mobbing|represalia/, trozos: [et("a4", "2", /^2\.|^[ceh]\)/), et("a50", undefined, /^1\.|^[ac]\)|^2\./)] },
  // «Dime los derechos que tengo»: los de todos los días, uno de cada.
  { cuando: /derechos\b|derecho (a|de)\b|tengo derecho|\bley(es)?\b|estatuto|me pueden?\b|\blegal\b|convenio/, trozos: [
    et("a4", "2", /^2\.|^[cdefh]\)/), et("a34", "1", /cuarenta horas/), et("a34", "3", /doce horas/), et("a38", "1", /treinta/),
    et("a37", "3", /^(a|b|b bis)\)/), et("a48", "4", /^4\./), et("a59", "4")] },
];

const llano = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const hoyEnNumero = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Madrid" }).replace(/-/g, "");

/** El XML del BOE trae todas las redacciones: la de hoy es la última que ya ha entrado en vigor. */
export function redaccionEnVigor(xml: string, hoy = hoyEnNumero()): Articulo | null {
  const versiones = [...xml.matchAll(/<version ([^>]*)>([\s\S]*?)<\/version>/g)]
    .map((m) => ({ cambio: m[1].match(/id_norma="([^"]+)"/)?.[1] || "", vigor: m[1].match(/fecha_vigencia="(\d{8})"/)?.[1] || "", cuerpo: m[2] }))
    .filter((v) => v.vigor && v.vigor <= hoy);
  const v = versiones[versiones.length - 1];
  if (!v) return null;
  const leidos = [...v.cuerpo.matchAll(/<p class="([^"]*)"[^>]*>([\s\S]*?)<\/p>/g)]
    .map((m) => ({ clase: m[1], texto: m[2].replace(/<[^>]+>/g, "").replace(/&amp;/g, "&").replace(/&nbsp;|&#160;/g, " ").replace(/\s+/g, " ").trim() }))
    .filter((p) => p.texto && !/^(nota|cita)/.test(p.clase));
  // Las tablas (cuántos días de paro por días cotizados) vienen celda a celda: se juntan en un párrafo.
  const trozos: typeof leidos = [];
  for (const p of leidos) {
    const anterior = trozos[trozos.length - 1];
    if (/_tabla/.test(p.clase) && anterior && /_tabla/.test(anterior.clase)) anterior.texto += ` · ${p.texto}`;
    else trozos.push({ ...p });
  }
  // Algunos artículos traen detrás la redacción de antes («Téngase en cuenta que este artículo 50…»): fuera.
  const viejo = trozos.findIndex((p) => /^Téngase en cuenta/.test(p.texto));
  const parrafos = (viejo < 0 ? trozos : trozos.slice(0, viejo)).filter((p) => p.clase !== "articulo").map((p) => p.texto);
  return parrafos.length ? { cambio: v.cambio, vigor: v.vigor, parrafos } : null;
}

const leidos = new Map<string, { t: number; articulo: Articulo }>();

async function leerArticulo(norma: Norma, art: string): Promise<Articulo | null> {
  const clave = `${norma}|${art}`;
  const guardado = leidos.get(clave);
  if (guardado && Date.now() - guardado.t < 12 * 3600 * 1000) return guardado.articulo;
  try {
    const r = await fetch(`https://www.boe.es/datosabiertos/api/legislacion-consolidada/id/${NORMAS[norma].id}/texto/bloque/${art}`, {
      headers: { Accept: "application/xml" }, signal: AbortSignal.timeout(5000),
    });
    const articulo = r.ok ? redaccionEnVigor(await r.text()) : null;
    if (!articulo) throw new Error(`HTTP ${r.status} sin texto`);
    leidos.set(clave, { t: Date.now(), articulo });
    return articulo;
  } catch (e) {
    console.error(`[leyes] BOE ${norma} ${art}:`, (e as Error).message);
    return guardado?.articulo ?? null;
  }
}

/** Los párrafos de un trozo: del «3.» al «4.», y de esos, los que cumplen `solo`. */
export function parrafosDe(a: Articulo, t: Pick<Trozo, "apartados" | "solo">): string[] {
  let p = a.parrafos;
  if (t.apartados) {
    const desde = p.findIndex((x) => x.startsWith(`${t.apartados}. `));
    if (desde < 0) return [];
    const hasta = p.findIndex((x, i) => i > desde && x.startsWith(`${Number(t.apartados) + 1}. `));
    p = p.slice(desde, hasta < 0 ? undefined : hasta);
  }
  return t.solo ? p.filter((x) => t.solo!.test(x)) : p;
}

const corta = (s: string, n: number) => (s.length <= n ? s : s.slice(0, s.lastIndexOf(" ", n)) + "…");
const fecha = (f: string) => `${Number(f.slice(6))}/${Number(f.slice(4, 6))}/${f.slice(0, 4)}`;

/**
 * Lo que no sale en el artículo. Los 10 días por fallecimiento y las 20 semanas por nacimiento
 * son del Real Decreto-ley 42/2026: el Congreso tiene que confirmarlo a finales de diciembre, y
 * si no lo hace, el BOE vuelve a la redacción de antes y aquí se lee sola.
 */
function avisosDe(a: Articulo, art: string, hoy: string): string[] {
  // Contestaba «pueden preguntártelo, pero la ley lo prohíbe» (22 dic 2026).
  if (a.cambio === "BOE-A-2026-24121" && art === "a5") {
    return ["En claro: NO pueden preguntar cuánto cobra o cobraba, está prohibido (y si lo hacen, no tiene que contestar); y la oferta tiene que llevar el sueldo inicial y el convenio."];
  }
  if (a.cambio !== "BOE-A-2026-24700" || !/^a(37|48)$/.test(art)) return [];
  return [
    // El modelo de respaldo sumaba a los 10 los 2 de viaje, que son solo de los de 3.
    ...(art === "a37" ? ["En claro, si fallece: marido, mujer, pareja de hecho, padre, madre, hijo o hija, 10 días laborables, haya que viajar o no (nunca 12); hermanos, abuelos, nietos, suegros o cuñados, 3 días laborables, o 5 si hay que viajar."] : []),
    ...(art === "a48" ? ["La semana 20.ª por nacimiento se puede pedir desde el 1/3/2027."] : []),
    ...(hoy <= "20261231" ? ["Los 10 días por fallecimiento y las 20 semanas por nacimiento están en vigor desde el 26/11/2026, pero vienen de un real decreto-ley que el Congreso tiene que confirmar a finales de diciembre: si le hablas de uno de ellos, dile en media frase que lo compruebe antes de pedirlo."] : []),
  ];
}

/**
 * ¿El mensaje pregunta por algo de lo que dice la ley? Como mucho dos asuntos («me han
 * despedido estando de baja»); los derechos en general, solo si no nombra ninguno.
 */
export function asuntoLegal(mensaje: string): Trozo[] | null {
  const t = llano(mensaje || "");
  const suyos = ASUNTOS.filter((a) => a.cuando.test(t));
  if (!suyos.length) return null;
  const [uno, dos] = suyos;
  if (!dos || dos === ASUNTOS[ASUNTOS.length - 1]) return uno.trozos;
  return [...uno.trozos, ...dos.trozos.filter((x) => !uno.trozos.some((y) => y.norma === x.norma && y.art === x.art))];
}

/**
 * El texto en vigor de lo que pregunta, listo para el modelo, o "" si no va de leyes
 * o si el BOE no contesta y no hay nada guardado.
 */
export async function leyParaPregunta(mensaje: string, maximo = 5200): Promise<string> {
  const trozos = asuntoLegal(mensaje);
  if (!trozos) return "";
  const claves = [...new Set(trozos.map((t) => `${t.norma}|${t.art}`))];
  const articulos = new Map(await Promise.all(claves.map(async (k) => {
    const [norma, art] = k.split("|") as [Norma, string];
    return [k, await leerArticulo(norma, art)] as const;
  })));
  const hoy = hoyEnNumero();
  const partes: string[] = [];
  const avisos = new Set<string>();
  let queda = maximo;
  for (const k of claves) {
    const a = articulos.get(k);
    if (!a) continue;
    const [norma, art] = k.split("|") as [Norma, string];
    const suyos = trozos.filter((t) => t.norma === norma && t.art === art);
    const parrafos = [...new Set(suyos.flatMap((t) => parrafosDe(a, t)))].map((p) => `- ${corta(p, 620)}`);
    if (!parrafos.length) continue;
    const n = NORMAS[norma];
    const cabeza = `${n.nombre}, artículo ${art.slice(1)} (redacción en vigor desde el ${fecha(a.vigor)}). Enlace: https://www.boe.es/buscar/act.php?id=${n.id}#${art}`;
    avisosDe(a, art, hoy).forEach((x) => avisos.add(x));
    const cuerpo: string[] = [];
    queda -= cabeza.length;
    for (const p of parrafos) {
      if (queda < p.length) break;
      cuerpo.push(p);
      queda -= p.length;
    }
    if (cuerpo.length) partes.push([cabeza, ...cuerpo].join("\n"));
  }
  if (!partes.length) return "";
  return `-------- LO QUE DICE HOY LA LEY EN ESPAÑA (leído en el BOE; manda sobre cualquier otra cifra) --------
Si pregunta por esto, contéstale con ello y con palabras de la calle: primero la cifra o el plazo que le importa, sin copiar párrafos. Nombra la ley y el artículo una vez, con su enlace. Recuerda que su convenio puede mejorarlo, nunca empeorarlo. No le mandes «a un experto» en vez de contestar.
${partes.join("\n\n")}${avisos.size ? `\n\nAVISO: ${[...avisos].join(" ")}` : ""}`;
}
