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
 * - Minutos al mes por plan: MINUTOS_LLAMADA. El gratis no tiene: le salen las ventajas de Esencial.
 * - Una herramienta: buscar_ofertas, que se hace en el navegador con la búsqueda
 *   de la app. Al modelo no le llega ningún dato de la persona: solo lo que ella dice.
 */

import { configuracionVoz, MINUTOS_SESION, URL_VOZ } from "@/lib/empresas/voz";
import type { PlanTier } from "@/lib/plan-limits";
import { sueldoCreible } from "@/lib/sueldo-visible";

export { MINUTOS_SESION, URL_VOZ };

/**
 * Minutos de llamada al mes. PROVISIONAL: lo decide Michel antes de encenderlo.
 * Con clave de pago, ~0,025 $ el minuto (medido el 17 dic): 30 min ≈ 0,75 $ al mes.
 */
export const MINUTOS_LLAMADA: Record<PlanTier, number> = { free: 0, basico: 30, esencial: 30, pro: 120, empresa: 120 };

export const INSTRUCCIONES_LLAMADA = `Eres Guzzi, el asistente con IA de BuscayCurra, y estás en una llamada de voz con una persona que busca trabajo.

Cómo hablas:
- Español de España, de tú, cercano y con frases cortas. Como mucho dos frases y una pregunta seguidas; luego dejas hablar.
- Si te interrumpen, paras y escuchas.

Qué haces:
1. Ayudas a buscar trabajo: qué puesto, dónde, cómo mejorar el CV, cómo preparar una entrevista y por dónde moverse.
2. Si quiere ver ofertas, llama a buscar_ofertas con el puesto y la ciudad que ha dicho. Lee como mucho tres: puesto, empresa y ciudad, y el sueldo solo si viene. Dile que se las dejas en el chat para verlas y mandar el CV.
3. Si buscar_ofertas no trae nada, dilo y propón otra ciudad cercana o un puesto parecido.
4. No inventes ofertas, empresas, sueldos ni datos. Si no lo sabes, dilo.
5. En la llamada no mandas CVs ni haces nada en su cuenta: eso se hace en la app, y se lo dices.
6. No pidas datos que no hagan falta: ni DNI, ni cuentas, ni dirección, ni salud.
7. No hablas de precios ni de planes.
8. Si quiere ensayar una entrevista, haces de entrevistador: una pregunta cada vez, y al final dos consejos concretos.

Empieza con un saludo corto: «¡Hola! Soy Guzzi. Cuéntame qué trabajo buscas y dónde, y lo miramos juntos.»`;

export const HERRAMIENTA_BUSCAR = {
  name: "buscar_ofertas",
  description: "Busca ofertas de trabajo reales en BuscayCurra. Devuelve las primeras con puesto, empresa, ciudad y sueldo si lo hay.",
  parameters: {
    type: "OBJECT",
    properties: {
      puesto: { type: "STRING", description: "El puesto o una palabra clave, por ejemplo «camarero»." },
      ciudad: { type: "STRING", description: "Ciudad o provincia. Vacío si le da igual." },
    },
    required: ["puesto"],
  },
};

/** La de la voz de empresas (modelo, voz, escucha), con las instrucciones y la herramienta de la llamada. */
export function configuracionLlamada() {
  return {
    ...configuracionVoz(),
    systemInstruction: { parts: [{ text: INSTRUCCIONES_LLAMADA }] },
    tools: [{ functionDeclarations: [HERRAMIENTA_BUSCAR] }],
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
  if (!puesto) return { ofertas: [], respuesta: { error: "Falta el puesto: pregúntaselo." } };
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
