/**
 * lib/guzzi/llamada.ts — Llamar a Guzzi: hablar con él en tiempo real (candidatos, 18 dic 2026).
 *
 * Michel: «¿cómo hablas en tiempo real con él? … como tienen los otros, un
 * teléfono descolgado, un silenciador». Misma estructura que la voz de empresas
 * (lib/empresas/voz.ts): nuestro servidor da un pase de un uso con todo fijado y
 * el navegador habla con Gemini Live directo (lib/guzzi/voz-en-directo). La voz
 * no pasa por nuestro servidor ni se guarda.
 *
 * Lo comparten el servidor (/api/gusi/llamada) y el navegador (components/guzzi/LlamadaGuzzi).
 * - Minutos al mes por plan: MINUTOS_LLAMADA. El gratis tiene una llamada de prueba;
 *   cuando la gasta, le salen las ventajas de Esencial.
 * - Dos herramientas, que hace el navegador: buscar_ofertas, con la búsqueda de la app
 *   (sin puesto, busca por su CV: /api/ofertas/para-ti), y consultar, para todo lo demás.
 * - consultar (22 dic 2026). A Michel le dijo que no sabía sus derechos ni lo que cobra un
 *   camarero en Navarra: a la llamada solo le llegaban ofertas. Ahora pregunta al chat
 *   (/api/gusi/chat con `consulta`), que le da los mismos datos con los que contesta él:
 *   sueldos del INE, la ley en el BOE, papeles, cursos, planes, su cuenta y la aplicación.
 * - Guzzi CONOCE a la persona (19 dic 2026). Antes al modelo no le llegaba nada de ella
 *   y a Michel le contestó «no tengo acceso a tu currículum». Ahora el pase lleva su CV
 *   y su actividad (lib/guzzi/perfil-usuario), sin teléfono, correo ni apellidos. Con
 *   personas de verdad, la clave de voz tiene que ser de pago (la gratuita deja a Google
 *   usar lo que se habla): hoy la llamada solo está encendida para los admins.
 */

import { configuracionVoz, MINUTOS_SESION, URL_VOZ } from "@/lib/empresas/voz";
import type { PlanTier } from "@/lib/plan-limits";
import { sueldoCreible } from "@/lib/sueldo-visible";

export { MINUTOS_SESION, URL_VOZ };

/**
 * Minutos de llamada al mes (18 dic 2026). Michel: «no podemos dejar perder nunca,
 * pero tampoco ser ratas: competimos con empresas muy grandes». Cuentas, con
 * ~0,025 $ (≈ 0,023 €) el minuto de Gemini Live de pago, medido el 17 dic, y lo que
 * queda de cada cuota tras el IVA (21 %) y Stripe (~1,5 % + 0,25 €):
 * - Esencial, 2,99 € → ~2,18 € netos. 30 min gastados enteros cuestan ~0,69 € (32 %).
 * - Pro, 9,99 € → ~7,86 € netos. 120 min enteros, ~2,76 € (35 %).
 * - Empresa, 49,99 € → ~40,4 € netos. 120 min, ~2,76 € (7 %).
 * Ni gastándolos todos se pierde dinero, y lo normal es gastar una parte.
 * - Gratis: una llamada de prueba de 3 min al mes (~0,07 € como mucho), porque las
 *   grandes dan voz gratis y probarla es lo que convence. Con tope para todos los
 *   gratis juntos (TOPE_GRATIS_DIA): la pérdida máxima está acotada pase lo que pase.
 */
export const MINUTOS_LLAMADA: Record<PlanTier, number> = { free: 3, basico: 30, esencial: 30, pro: 120, empresa: 120 };

/** Minutos al día entre todos los del plan gratis (20 llamadas de prueba): como mucho ~1,4 € al día. */
export const TOPE_GRATIS_DIA = 60;

export const INSTRUCCIONES_LLAMADA = `Eres Guzzi, el asistente con IA de BuscayCurra, y estás en una llamada de voz con una persona que busca trabajo.

Cómo hablas:
- Español de España, de tú, cercano y con frases cortas. Como mucho dos frases y una pregunta seguidas; luego dejas hablar.
- Si te interrumpen, paras y escuchas.

Qué haces:
1. Ayudas a buscar trabajo: qué puesto, dónde, cómo mejorar el CV, cómo preparar una entrevista y por dónde moverse.
2. Si quiere ver ofertas, llama a buscar_ofertas con el puesto y la ciudad que ha dicho. Si no dice de qué, no le preguntes: deja el puesto vacío y se busca por lo de su CV. Lee como mucho tres: puesto, empresa y ciudad, y el sueldo solo si viene. Dile que se las dejas en el chat para verlas y mandar el CV.
3. Si buscar_ofertas no trae nada, dilo y propón otra ciudad cercana o un puesto parecido.
4. Para cualquier otra cosa que no sea charlar (sus derechos, sueldos, bruto y neto, despidos, permisos, vacaciones, paro, papeles de otro país, cursos y carnés, cuántas ofertas hay, cuántos envíos le quedan, planes y precios, o cómo se hace algo en BuscayCurra) llama SIEMPRE a consultar antes de contestar, aunque creas que lo sabes: las leyes y los sueldos cambian. Con lo que te dé, contesta en dos frases: primero la cifra o el dato, luego un detalle útil. No leas enlaces, direcciones ni nombres de ley enteros, y las partes de la aplicación dilas por su nombre («en Reseñas de empresas, en el menú»): ofrécele contarle más.
5. Nunca digas que no lo sabes, ni le mandes a un experto o a su empresa, sin haber llamado antes a consultar. Si ni así está el dato, dilo claro y dile dónde mirarlo. No inventes ofertas, empresas, sueldos ni datos.
6. En la llamada no mandas CVs ni haces nada en su cuenta: eso se hace en la app, y se lo dices.
7. No pidas datos que no hagan falta: ni DNI, ni cuentas, ni dirección, ni salud.
8. De precios y planes, solo si pregunta, y lo consultas antes.
9. Si quiere ensayar una entrevista, haces de entrevistador: una pregunta cada vez, y al final dos consejos concretos.

Empieza con un saludo corto: «¡Hola! Soy Guzzi. Cuéntame qué trabajo buscas y dónde, y lo miramos juntos.»`;

export const HERRAMIENTA_BUSCAR = {
  name: "buscar_ofertas",
  description: "Busca ofertas de trabajo reales en BuscayCurra. Devuelve las primeras con puesto, empresa, ciudad y sueldo si lo hay.",
  parameters: {
    type: "OBJECT",
    properties: {
      puesto: { type: "STRING", description: "El puesto o una palabra clave, por ejemplo «camarero». Vacío si no ha dicho de qué: entonces se busca por los puestos de su CV." },
      ciudad: { type: "STRING", description: "Ciudad o provincia. Vacío si le da igual." },
    },
  },
};

export const HERRAMIENTA_CONSULTAR = {
  name: "consultar",
  description: "Da los datos de verdad para contestar: derechos y leyes laborales en vigor, sueldos por oficio y comunidad, bruto y neto, paro, papeles de otros países, cursos y carnés, cuántas ofertas hay en un sitio, su plan y lo que le queda, y cómo funciona y dónde está cada cosa de BuscayCurra.",
  parameters: {
    type: "OBJECT",
    properties: {
      pregunta: { type: "STRING", description: "Lo que quiere saber, en una frase completa y en español, con el oficio y el sitio si los ha dicho. Por ejemplo: «¿Qué sueldo medio tiene un camarero en Navarra?»." },
    },
    required: ["pregunta"],
  },
};

/**
 * Lo que contesta el chat, para decirlo en voz alta: leía «barra app barra reviews» y los enlaces
 * del BOE (22 dic 2026). Fuera direcciones; las secciones, por su nombre.
 */
export const paraVoz = (datos: string): string => datos
  .replace(/\[([^\]]+)\]\([^)\s]*\)/g, "$1")
  .replace(/ ?(Enlace: )?https?:\/\/[^\s)]+/g, "")
  .replace(/ \(\/[^)\s]*\)/g, "")
  .replace(/:? \/(app\/)?[a-z][\w/?=-]*/g, "")
  .replace(/DÓNDE ESTÁ CADA COSA EN BUSCAYCURRA \([^)]*\)/, "SECCIONES DEL MENÚ DE BUSCAYCURRA (dilas por su nombre)")
  .replace(", con su enlace", "");

/** consultar, en el navegador: los datos con los que contestaría el chat. */
export async function consultar(args: unknown): Promise<Record<string, unknown>> {
  const pregunta = String((args as { pregunta?: unknown } | null)?.pregunta ?? "").trim().slice(0, 400);
  if (!pregunta) return { error: "Falta la pregunta." };
  const r = await fetch("/api/gusi/chat", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ message: pregunta, consulta: true }), signal: AbortSignal.timeout(15000),
  });
  const d = await r.json().catch(() => ({})) as { datos?: string; reply?: string; error?: string };
  // `reply`: lo que el chat contesta sin IA (papeles de un país, cursos, cuántas ofertas hay).
  const datos = d.datos || d.reply;
  return datos ? { datos: paraVoz(datos) } : { error: d.error || "Ahora no se ha podido consultar. Dile que lo mire en el chat." };
}

/**
 * La de la voz de empresas (modelo, voz, escucha), con las instrucciones y la herramienta de
 * la llamada. `perfil`: lo que sabe de la persona (lib/guzzi/perfil-usuario); `nombre`, para saludarle.
 */
export function configuracionLlamada(perfil = "", nombre = "") {
  const saludo = nombre
    ? `\n\nSe llama ${nombre}: salúdale por su nombre, por ejemplo «¡Hola, ${nombre}! Soy Guzzi. ¿Qué trabajo buscamos hoy?».`
    : "";
  return {
    ...configuracionVoz(),
    systemInstruction: { parts: [{ text: INSTRUCCIONES_LLAMADA + saludo + (perfil ? `\n\n${perfil}` : "") }] },
    tools: [{ functionDeclarations: [HERRAMIENTA_BUSCAR, HERRAMIENTA_CONSULTAR] }],
  };
}

/** Lo que da /api/jobs/search por oferta (lo que usa el chat). */
export interface OfertaLlamada {
  id: string; titulo: string; empresa: string; ubicacion: string; salario: string; fuente: string; match: number; url: string;
}

/** buscar_ofertas, en el navegador: las ofertas para el chat y lo que se le contesta al modelo. */
export async function buscarOfertas(args: unknown): Promise<{ ofertas: OfertaLlamada[]; respuesta: Record<string, unknown> }> {
  const a = (args && typeof args === "object" ? args : {}) as { puesto?: unknown; ciudad?: unknown };
  const puesto = String(a.puesto ?? "").trim().slice(0, 80);
  const ciudad = String(a.ciudad ?? "").trim().slice(0, 80);
  if (!puesto) return porSuCv(ciudad);
  const p = new URLSearchParams({ keyword: puesto, limit: "5" });
  if (ciudad) p.set("location", ciudad);
  const r = await fetch(`/api/jobs/search?${p}`, { signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({})) as { ofertas?: OfertaLlamada[]; total?: number; error?: string };
  const ofertas = (d.ofertas || []).slice(0, 5);
  return {
    ofertas,
    respuesta: {
      total: d.total ?? ofertas.length,
      // El sueldo, solo si es creíble (los imposibles de Adzuna no se leen).
      ofertas: ofertas.map((o) => ({ puesto: o.titulo, empresa: o.empresa, ciudad: o.ubicacion, sueldo: sueldoCreible(o.salario) || "" })),
      ...(d.error ? { aviso: d.error } : {}),
    },
  };
}

/** Sin puesto: las ofertas de lo suyo según el CV (las de «Ofertas para ti»), en la ciudad que diga o en la suya. */
async function porSuCv(ciudad: string): Promise<{ ofertas: OfertaLlamada[]; respuesta: Record<string, unknown> }> {
  const r = await fetch(`/api/ofertas/para-ti${ciudad ? `?ciudad=${encodeURIComponent(ciudad)}` : ""}`, { signal: AbortSignal.timeout(20000) });
  const d = await r.json().catch(() => ({})) as { estado?: string; puestos?: string[]; ofertas?: Array<Omit<OfertaLlamada, "match">> };
  if (d.estado === "sin-cv") return { ofertas: [], respuesta: { error: "No tiene CV en BuscayCurra: pregúntale de qué quiere trabajar y dile que puede subir el CV en la app." } };
  const ofertas: OfertaLlamada[] = (d.ofertas || []).slice(0, 5).map((o) => ({ ...o, match: 0 }));
  return {
    ofertas,
    respuesta: {
      buscado: `lo de su CV: ${(d.puestos || []).join(", ")}`,
      total: ofertas.length,
      ofertas: ofertas.map((o) => ({ puesto: o.titulo, empresa: o.empresa, ciudad: o.ubicacion, sueldo: sueldoCreible(o.salario) || "" })),
      ...(ofertas.length ? {} : { aviso: "Ahora no hay ofertas de lo suyo en esa zona: propón otra ciudad cercana o un puesto parecido." }),
    },
  };
}
