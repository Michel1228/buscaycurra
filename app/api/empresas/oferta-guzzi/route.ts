/**
 * /api/empresas/oferta-guzzi — Guzzi redacta la oferta con la empresa (piloto, 17 dic 2026).
 *
 * GET  → { activo }: si a quien mira le sale el redactor (interruptor del piloto).
 * POST { texto, borrador } → la ficha con lo nuevo aplicado y lo que falta por preguntar.
 *
 * NO GUARDA NADA. Ni la conversación ni la ficha: la ficha vive en el navegador
 * y solo se manda, como cualquier oferta, cuando la empresa pulsa el botón de
 * /empresas/publicar (que la guarda en oferta_empresa, pendiente de revisar).
 * Al modelo va solo lo que escribe la empresa y la ficha; nada de candidatos.
 *
 * INTERRUPTOR. Sin GUZZI_EMPRESAS_MVP=1 no existe para nadie. Con él, solo para
 * los correos o ids de GUZZI_EMPRESAS_PILOTO (separados por comas; «*» = todos)
 * y para ADMIN_EMAILS. Vuelta atrás: quitar la variable y reiniciar.
 */
import { NextRequest, NextResponse } from "next/server";
import { getUsuario, correoSinVerificar, type AuthUser } from "@/lib/auth-server";
import { checkUserRateLimit, RATE_LIMIT_MESSAGE } from "@/lib/rate-limit-user";
import {
  aplicarCambios, borradorDe, preguntasQueFaltan, SECTORES_OFERTA, JORNADAS_OFERTA, type BorradorOferta,
} from "@/lib/empresas/borrador-oferta";
import { deTema } from "@/lib/empresas/reglas";

export const dynamic = "force-dynamic";

const lista = (v?: string) => (v || "").split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

function enPiloto(u: AuthUser): boolean {
  if (process.env.GUZZI_EMPRESAS_MVP !== "1") return false;
  const piloto = lista(process.env.GUZZI_EMPRESAS_PILOTO);
  const email = (u.email || "").toLowerCase();
  return piloto.includes("*") || piloto.includes(u.id.toLowerCase()) || (!!email && piloto.includes(email))
    || (!!email && lista(process.env.ADMIN_EMAILS).includes(email));
}

const INSTRUCCIONES = `Eres Guzzi y ayudas a una empresa pequeña a redactar UNA oferta de trabajo.
Recibes la ficha actual (JSON) y lo último que ha dicho la empresa. Contesta SOLO con un JSON así:
{"cambios": {...}, "dudas": ["..."], "no_publicar": false}

Campos de la ficha: puesto, municipio, sector, jornada, horario, salario, tareas (lista), incorporacion, requisitos (lista), preferencias (lista), sinRequisitos (true si ha dicho que no hace falta nada).

Reglas:
1. En "cambios" pon SOLO los campos que lo último que ha dicho la empresa añade o corrige. Si corrige solo una parte, el campo nuevo junta lo que sigue valiendo de antes con la corrección, sin perder nada: si el horario era «de lunes a viernes, de 8 a 15» y ahora dice «la primera semana, también el sábado», queda «de lunes a viernes, de 8 a 15; la primera semana, también el sábado». En las listas devuelve la lista completa nueva.
2. No inventes nada: ni salario, ni jornada, ni horario, ni carnés, ni títulos, ni municipio. No deduzcas el municipio de un código postal, del nombre de la empresa ni de nada que no haya dicho. Lo que no ha dicho no va en "cambios".
3. "requisitos" es lo que la empresa ha dicho que EXIGE; "preferencias", lo que solo valora. Si no está claro si algo es imprescindible o se valora (por ejemplo «con carretilla»), no lo pongas en ninguna de las dos y escribe una duda: si es imprescindible o se valora, y si pide carné o formación.
4. Si las tareas piden una experiencia concreta y no ha dicho si la exige, pregunta si esa experiencia es imprescindible o se valora.
5. Si el horario es impreciso («temprano», «por la mañana»), apunta lo dicho en "horario" y escribe una duda pidiendo la hora concreta.
6. Nunca pongas como requisito ni preferencia la edad, el sexo, el aspecto, la nacionalidad u origen, el estado civil, los hijos, la salud, la religión ni la ideología.
7. "sector" solo puede ser uno de: ${SECTORES_OFERTA.join(", ")}. "jornada", solo si la ha dicho, uno de: ${JORNADAS_OFERTA.join(", ")}.
8. Si dice que no se publique todavía o que espere, "no_publicar": true.
9. Si dice que no hace falta experiencia ni nada (o que ya le enseñan), pon dentro de "cambios" "sinRequisitos": true.
10. Español de España, frases cortas. Las dudas: como mucho 2, cada una una pregunta corta que se conteste rápido.`;

/** Pide el JSON al modelo de Guzzi (gpt-5.6-luna) y, si no está o falla, a Groq. */
async function preguntarAlModelo(entrada: string): Promise<Record<string, unknown> | null> {
  const intentos: { url: string; clave?: string; cuerpo: Record<string, unknown> }[] = [
    { url: "https://api.openai.com/v1/chat/completions", clave: process.env.OPENAI_API_KEY,
      cuerpo: { model: "gpt-5.6-luna", reasoning_effort: "low", max_completion_tokens: 1200 } },
    { url: "https://api.groq.com/openai/v1/chat/completions", clave: process.env.GROQ_API_KEY,
      cuerpo: { model: "openai/gpt-oss-120b", reasoning_effort: "low", max_tokens: 1200, temperature: 0.2 } },
  ];
  for (const i of intentos) {
    if (!i.clave) continue;
    try {
      const res = await fetch(i.url, {
        method: "POST",
        headers: { Authorization: `Bearer ${i.clave}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          ...i.cuerpo,
          response_format: { type: "json_object" },
          messages: [{ role: "system", content: INSTRUCCIONES }, { role: "user", content: entrada }],
        }),
        signal: AbortSignal.timeout(25000),
      });
      if (!res.ok) { console.error("[oferta-guzzi] modelo HTTP", res.status); continue; }
      const data = await res.json() as { choices?: { message?: { content?: string } }[] };
      const texto = data.choices?.[0]?.message?.content || "";
      const json = texto.slice(texto.indexOf("{"), texto.lastIndexOf("}") + 1);
      if (json) return JSON.parse(json) as Record<string, unknown>;
    } catch (e) { console.error("[oferta-guzzi] modelo:", (e as Error).message); }
  }
  return null;
}

export async function GET(req: NextRequest) {
  const u = await getUsuario(req);
  return NextResponse.json({ activo: !!u && enPiloto(u) });
}

export async function POST(req: NextRequest) {
  const sinVerificar = await correoSinVerificar(req);
  if (sinVerificar) return sinVerificar;
  const u = await getUsuario(req);
  if (!u) return NextResponse.json({ error: "Tu sesión ha caducado. Vuelve a entrar: la ficha sigue guardada en este dispositivo." }, { status: 401 });
  if (!enPiloto(u)) return NextResponse.json({ error: "No disponible" }, { status: 404 });
  if (!(await checkUserRateLimit("oferta-guzzi", u.id, 40, 3600))) return NextResponse.json({ error: RATE_LIMIT_MESSAGE }, { status: 429 });

  const cuerpo = await req.json().catch(() => null) as { texto?: unknown; borrador?: unknown } | null;
  const texto = typeof cuerpo?.texto === "string" ? cuerpo.texto.trim().slice(0, 2000) : "";
  if (!texto) return NextResponse.json({ error: "Cuéntame qué persona necesitas." }, { status: 400 });
  const actual: BorradorOferta = borradorDe(cuerpo?.borrador);

  const respuesta = await preguntarAlModelo(`Ficha actual:\n${JSON.stringify(actual)}\n\nLo último que ha dicho la empresa:\n${texto}`);
  if (!respuesta) {
    return NextResponse.json({ error: "Guzzi no ha podido contestar ahora. Prueba otra vez o rellena el formulario de abajo." }, { status: 503 });
  }

  const cambios = respuesta.cambios && typeof respuesta.cambios === "object" ? { ...respuesta.cambios as Record<string, unknown> } : {};
  // A veces lo pone fuera de "cambios", junto a no_publicar.
  if (respuesta.sinRequisitos === true) cambios.sinRequisitos = true;
  const { borrador, cambiados, quitados } = aplicarCambios(actual, cambios);
  const dudas = (Array.isArray(respuesta.dudas) ? respuesta.dudas : [])
    .filter((d): d is string => typeof d === "string" && d.trim() !== "").map((d) => d.trim().slice(0, 200)).slice(0, 2);
  const preguntas = preguntasQueFaltan(borrador, dudas);

  const partes: string[] = [];
  if (respuesta.no_publicar === true) partes.push("Vale, queda en borrador: no se manda nada hasta que tú pulses el botón.");
  for (const q of quitados) partes.push(`He quitado «${q.texto}»: en una oferta no se puede pedir nada ${deTema(q.tema)}.`);
  if (preguntas.length) partes.push(preguntas.slice(0, 2).join(" "));
  else partes.push("La ficha está completa. Revísala abajo: no se manda nada hasta que pulses el botón del final.");

  return NextResponse.json({ borrador, cambiados, preguntas, mensaje: partes.join(" ") });
}
