// GUZZI SABE CONTESTAR — las pruebas del banco (22 dic 2026).
//
// Michel, en una llamada: «Dime los derechos que tengo yo» y «¿Qué sueldo de media está el de
// camarero en Navarra?», y Guzzi le dijo que no lo sabía. A la llamada solo le llegaban ofertas,
// y el chat iba con cifras escritas a mano (un camarero por debajo del mínimo, 2 días por
// fallecimiento cuando ya eran 10).
//
// Se le pregunta como lo hace la llamada (`consulta`, que da los datos sin otra IA: no gasta) y
// se mira que cada dato esté, que no se mande nada y que el pase lleve la herramienta. Y dos
// preguntas al chat entero, con la IA gratuita de Groq, para ver que esos datos los usa.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { unlinkSync } from "node:fs";
import { WEB, sesion } from "./web-pruebas.mjs";

/** Lo que hace la llamada con la respuesta antes de dársela a la voz. */
function cargarParaVoz() {
  execFileSync("npx", ["esbuild", "lib/guzzi/llamada.ts", "--bundle", "--format=cjs", "--platform=node", "--outfile=.banco-llamada.cjs", "--log-level=error"], { shell: true });
  try { return createRequire(import.meta.url)("../.banco-llamada.cjs").paraVoz; } finally { unlinkSync(".banco-llamada.cjs"); }
}

const CASOS = [
  ["¿Qué sueldo de media está el de camarero en Navarra?", [/SUELDO MEDIO de camareros/, /en Navarra: unos 2\d\.\d00 €/, /INE/, /netos al mes/]],
  ["Dime los derechos que tengo yo", [/LO QUE DICE HOY LA LEY/, /cuarenta horas/, /treinta días naturales/, /artículo 37/]],
  ["¿Cuántos días me dan si se muere mi padre?", [/artículo 37/, /b bis\)/, /laborables/, /3 días laborables, o 5 si hay que viajar/]],
  ["Voy a ser padre, ¿cuánto permiso tengo?", [/artículo 48/, /semanas/]],
  ["¿Cuánto tiempo tengo para reclamar un despido?", [/artículo 59/, /veinte días/, /hábiles/]],
  ["¿Me puede la empresa obligar a trabajar en festivo?", [/artículo 37/, /catorce al año/]],
  ["¿Qué dice el convenio de hostelería de Navarra?", [/CONVENIOS COLECTIVOS/, /REGCON/, /no digas cifras/]],
  ["¿Tienen que poner el sueldo en la oferta?", [/Ley de Empleo, artículo 5/, /deberán incluir la retribución inicial/, /historial retributivo/, /NO pueden preguntar cuánto cobra/]],
  ["¿Cuánto se me queda en neto de 24.000 brutos al año?", [/19\.\d{3} € netos/, /1\.600 € al mes/]],
  ["¿Cuánto cuesta el plan Pro?", [/9,99 €/, /350 a la semana/, /7 días gratis/]],
  ["¿Dónde veo las reseñas de una empresa?", [/Reseñas de empresas/, /por su nombre/]],
  ["¿Cómo invito a un amigo?", [/Invitar a alguien/, /5 envíos/]],
  ["¿Cuántos envíos me quedan hoy?", [/hoy le quedan \d+/]],
  ["¿Qué papeles necesito para trabajar en Alemania?", [/Alemania/, /Anmeldung|registro|documento/i]],
];

export async function probarGuzziSabe({ apunta }) {
  const G = "sabe";
  const paraVoz = cargarParaVoz();
  const s = await sesion("cand-esencial@example.com");
  const pide = (cuerpo) => fetch(`${WEB}/api/gusi/chat`, {
    method: "POST", headers: { Authorization: `Bearer ${s.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify(cuerpo), signal: AbortSignal.timeout(120000),
  }).then((r) => r.json());

  // 1. Lo que recibe la llamada, pregunta a pregunta (la primera, sola: compila la ruta).
  const mira = async ([pregunta, debe]) => {
    const t0 = Date.now();
    const d = await pide({ message: pregunta, consulta: true });
    const texto = paraVoz(String(d.datos || d.reply || d.error || ""));
    const falta = debe.filter((re) => !re.test(texto));
    // Lo de la llamada se lee en voz alta: sin enlaces ni rutas.
    const suelto = texto.match(/https?:\S*|\/app\/\S*/);
    if (suelto) falta.push(`(sin direcciones: ${suelto[0]})`);
    apunta(G, `llamada: «${pregunta}»`, falta.length === 0,
      falta.length ? `falta ${falta.join(" ")} en «${texto.slice(0, 160).replace(/\n/g, " ")}»` : `${texto.length} caracteres en ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  };
  await mira(CASOS[0]);
  for (let i = 1; i < CASOS.length; i += 4) await Promise.all(CASOS.slice(i, i + 4).map(mira));

  // 2. Desde la llamada no se manda nada, aunque se lo pidan y haya una propuesta pendiente en el historial.
  const envio = await pide({ message: "Manda mi CV a empleo@example.com", consulta: true,
    history: [{ role: "gusi", text: "📧 ¿Lo mando a **empleo@example.com**? Responde «sí»." }] });
  apunta(G, "llamada: «manda mi CV a…» no manda ni prepara nada", /no se mandan CVs/.test(envio.datos || ""), `«${String(envio.datos || envio.reply || envio.error).slice(0, 120)}»`);

  // 3. El pase de la llamada lleva las dos herramientas y la orden de consultar antes de decir «no lo sé».
  const rp = await fetch(`${WEB}/api/gusi/llamada`, {
    method: "POST", headers: { Authorization: `Bearer ${s.access_token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ accion: "empezar" }), signal: AbortSignal.timeout(60000),
  });
  const p = await rp.json().catch(() => ({}));
  if (p.id) await fetch(`${WEB}/api/gusi/llamada`, { method: "POST", headers: { Authorization: `Bearer ${s.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify({ accion: "colgar", id: p.id }) }).catch(() => {});
  const nombres = (p.setup?.tools?.[0]?.functionDeclarations || []).map((f) => f.name);
  const inst = String(p.setup?.systemInstruction?.parts?.[0]?.text || "");
  apunta(G, "llamada: lleva buscar_ofertas y consultar, y la orden de consultar antes de decir que no lo sabe",
    nombres.includes("buscar_ofertas") && nombres.includes("consultar") && /Nunca digas que no lo sabes/.test(inst), rp.ok ? nombres.join(", ") : `HTTP ${rp.status} ${p.error || ""}`);

  // 4. El chat entero, con IA: usa el dato en vez de escaquearse.
  for (const [pregunta, bien, mal] of [
    ["¿Qué sueldo de media está el de camarero en Navarra?", /\b(228\d\d|19\d\d)\b/],
    ["¿Cuántos días me dan si se muere mi padre?", /\b10\b|diez/i, /\b(12|doce) d[ií]as/i],
  ]) {
    const d = await pide({ message: pregunta });
    const t = String(d.reply || d.error || "").replace(/(\d)[.,\s](?=\d{3}\b)/g, "$1"); // 22 800, 22.800 → 22800
    apunta(G, `chat: «${pregunta}» da el dato`, bien.test(t) && !mal?.test(t) && !/no (lo sé|tengo (el|ese|ningún) dato)/i.test(t), `«${t.slice(0, 170).replace(/\n/g, " ")}»`);
  }
}
