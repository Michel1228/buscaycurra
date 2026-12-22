/**
 * lib/job-search/correo-enviable.ts — ¿Se le puede mandar el CV a esta oferta por correo?
 *
 * POR QUÉ (22 dic 2026, Michel: «no me está dando el correo y me está presentando
 * la oferta; hay que arreglarlo de raíz, son flujos de gente que perdemos»). La
 * oferta decía «Enviar CV» con un info@ adivinado y, al pulsar, el envío contestaba
 * «no sabemos si existe». Ahora la oferta y el envío leen lo mismo: la tabla
 * correo_estado, que calcula scripts/vps/correos-enviables.js con cada empresa,
 * país y correo. Si no se puede, la oferta lleva directa a inscribirse en su web.
 */
import { getPool } from "@/lib/db";
import { correoCreibleParaOferta } from "./correo-oferta";

/** Trozo de SELECT: ¿se le puede escribir? Vale para "JobListing" con ese alias (o sin él, ""). */
export const enviableSql = (a = "") => `(COALESCE(${a}"contactEmail", '') <> '' AND (
  EXISTS (SELECT 1 FROM correo_estado ce WHERE ce.empresa = COALESCE(lower(${a}company), '') AND ce.pais = lower(${a}country)
             AND ce.email = lower(${a}"contactEmail") AND ce.enviable)
  OR (${a}"contactEmailConfianza" = 'alta' AND NOT EXISTS (SELECT 1 FROM correo_estado ce WHERE ce.empresa = COALESCE(lower(${a}company), '')
             AND ce.pais = lower(${a}country) AND ce.email = lower(${a}"contactEmail")))))`;

/** El correo al que mandar el CV, o undefined. `enviable` sale de enviableSql(). */
export function correoParaElCv(o: { correo?: string | null; empresa?: string | null; pais?: string | null; confianza?: string | null; enviable?: unknown }): string | undefined {
  return o.enviable === true && correoCreibleParaOferta(o.correo, o.empresa, o.pais, o.confianza) ? (o.correo as string) : undefined;
}

/**
 * ¿Consta que este correo es de verdad de una empresa? Lo escribió ella en una oferta,
 * lo publica en su web, ya le llegó un CV o su servidor confirmó el buzón. A estos se
 * les escribe aunque sean genéricos (info@, rrhh@).
 */
export async function correoConfirmado(email: string): Promise<boolean> {
  try {
    const r = await getPool().query(
      `SELECT 1 FROM correo_estado WHERE email = $1 AND motivo IN ('oferta', 'web', 'entregado', 'buzon') LIMIT 1`,
      [email.trim().toLowerCase()]
    );
    return r.rows.length > 0;
  } catch (e) {
    console.warn("[correo-enviable]", (e as Error).message);
    return false;
  }
}
