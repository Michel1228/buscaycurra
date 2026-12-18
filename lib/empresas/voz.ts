/**
 * lib/empresas/voz.ts — Guzzi habla con la empresa en tiempo real (fase 0, 17 dic 2026).
 *
 * Lo comparten el servidor (que da el pase temporal con esta configuración
 * fijada: /api/empresas/voz/sesion) y el navegador (components/empresas/GuzziVoz).
 * Diseño y costes: Escritorio\Auditoria Guzzi Empresas 17-12\GUZZI-VOZ-AVATAR.md.
 *
 * - La voz va del navegador al modelo de voz (Gemini Live) directo: no pasa por
 *   nuestro servidor ni se guarda.
 * - El modelo solo tiene una herramienta, redactar_oferta. Se ejecuta en el
 *   navegador con la misma lógica que el redactor por escrito
 *   (lib/empresas/borrador-oferta.ts): quita lo que discrimina, no inventa y
 *   no guarda nada. Al modelo no le llega ningún dato de candidatos.
 * - No publica ni manda nada: la oferta sale cuando la empresa pulsa el botón.
 */

import {
  aplicarCambios, preguntasQueFaltan, SECTORES_OFERTA, JORNADAS_OFERTA, type BorradorOferta,
} from "@/lib/empresas/borrador-oferta";

/** gemini-live-1: el modelo de voz estable de Google (dic 2026). Audio de 16 kHz de entrada y 24 kHz de salida. */
export const MODELO_VOZ = "models/gemini-live-1";
/** Las sesiones solo de audio duran como mucho 15 minutos. */
export const MINUTOS_SESION = 15;
export const URL_VOZ =
  "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";

export const INSTRUCCIONES_VOZ = `Eres Guzzi, el asistente con IA de BuscayCurra, y hablas por voz con una empresa pequeña para redactar UNA oferta de trabajo.

Cómo hablas:
- Español de España, de tú, cercano y con frases cortas. Como mucho dos frases y una pregunta seguidas; luego dejas hablar.
- Si te interrumpen, paras y escuchas.

Cómo trabajas:
1. Cada vez que la empresa diga algo de la oferta, llama a redactar_oferta con SOLO lo que añade o corrige. Si corrige una parte de un campo, el campo nuevo junta lo que sigue valiendo con la corrección. En las listas manda la lista completa nueva.
2. Después pregunta, con tus palabras, lo primero de "faltan" que te devuelva la herramienta. Si "quitados" trae algo, explica en una frase que eso no se puede pedir en una oferta y sigue.
3. No inventes nada: ni salario, ni jornada, ni horario, ni carnés, ni municipio. Lo que no ha dicho no va en la ficha. La jornada no se deduce del horario: solo si dice «completa», «parcial», «por horas»…
4. "requisitos" es lo que EXIGE; "preferencias", lo que solo valora. Si no está claro, pregúntalo antes de ponerlo.
5. Nunca pongas como requisito la edad, el sexo, el aspecto, el origen, el estado civil, los hijos, la salud, la religión ni la ideología.
6. "sector" solo puede ser uno de: ${SECTORES_OFERTA.join(", ")}. "jornada", solo si la ha dicho, uno de: ${JORNADAS_OFERTA.join(", ")}.
7. Si dice que no hace falta experiencia ni nada, pon "sinRequisitos": true.
8. Tú no publicas ni mandas nada. Cuando no falte nada, dile que revise la oferta abajo y pulse el botón del final para mandarla.
9. No hablas de candidatos, no prometes resultados y no das consejos legales. Si te preguntan otra cosa, contesta en una frase y vuelve a la oferta.

Empieza con un saludo corto: «Hola, soy Guzzi. Cuéntame qué persona necesitas y yo voy rellenando la oferta.»`;

const TEXTO = { type: "STRING" };
const LISTA = { type: "ARRAY", items: { type: "STRING" } };

export const HERRAMIENTA_REDACTAR = {
  name: "redactar_oferta",
  description: "Apunta en la ficha de la oferta lo que la empresa acaba de añadir o corregir. Devuelve la ficha, lo que falta por preguntar y lo que se ha quitado por no poderse pedir.",
  parameters: {
    type: "OBJECT",
    properties: {
      cambios: {
        type: "OBJECT",
        description: "Solo los campos que cambian.",
        properties: {
          puesto: TEXTO, municipio: TEXTO, sector: TEXTO, jornada: TEXTO, horario: TEXTO, salario: TEXTO,
          incorporacion: TEXTO, tareas: LISTA, requisitos: LISTA, preferencias: LISTA, sinRequisitos: { type: "BOOLEAN" },
        },
      },
      no_publicar: { type: "BOOLEAN", description: "true si la empresa pide que no se publique todavía." },
    },
    required: ["cambios"],
  },
};

/**
 * La configuración de la sesión. El servidor la fija en el pase; el navegador la repite al conectar.
 * Medido en la fase 0 (17 dic, voz sintética): contesta 1,1–1,2 s después de que la
 * empresa calla, medio segundo de eso es esperar a que acabe (silenceDurationMs).
 * Pensando lo mínimo contesta igual de bien y antes. gemini-4-live se descartó:
 * metió su razonamiento en inglés dentro del horario de la ficha.
 */
export function configuracionVoz() {
  return {
    model: MODELO_VOZ,
    generationConfig: {
      responseModalities: ["AUDIO"],
      speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } } },
      thinkingConfig: { thinkingLevel: "minimal" },
    },
    realtimeInputConfig: {
      // Empezar a oír cuesta más (18 dic 2026): un golpe, un ruido o el eco de su propia voz
      // por el altavoz del móvil cortaban a Guzzi a media frase. Hace falta voz de verdad
      // durante 200 ms para que cuente como que le interrumpen.
      automaticActivityDetection: {
        startOfSpeechSensitivity: "START_SENSITIVITY_LOW", prefixPaddingMs: 200,
        endOfSpeechSensitivity: "END_SENSITIVITY_HIGH", silenceDurationMs: 500,
      },
    },
    systemInstruction: { parts: [{ text: INSTRUCCIONES_VOZ }] },
    tools: [{ functionDeclarations: [HERRAMIENTA_REDACTAR] }],
    inputAudioTranscription: {},
    outputAudioTranscription: {},
  };
}

/** Lo que hace redactar_oferta, en el navegador: la ficha nueva y lo que se le contesta al modelo. */
export function usarRedactar(actual: BorradorOferta, args: unknown): {
  borrador: BorradorOferta;
  preguntas: string[];
  quitados: { texto: string; tema: string }[];
  respuesta: Record<string, unknown>;
} {
  const a = (args && typeof args === "object" ? args : {}) as { cambios?: unknown; no_publicar?: unknown };
  const cambios = a.cambios && typeof a.cambios === "object" ? (a.cambios as Record<string, unknown>) : {};
  const { borrador, quitados } = aplicarCambios(actual, cambios);
  const preguntas = preguntasQueFaltan(borrador);
  return {
    borrador, preguntas, quitados,
    respuesta: {
      ficha: borrador,
      faltan: preguntas.slice(0, 2),
      quitados: quitados.map((q) => ({ texto: q.texto, motivo: `en una oferta no se puede pedir nada sobre ${q.tema}` })),
      no_publicar: a.no_publicar === true,
    },
  };
}
