/**
 * lib/job-search/contar-ofertas.ts — Cuántas ofertas vivas hay en un sitio (y de un puesto).
 *
 * POR QUÉ (22 dic 2026). «¿Cuántas ofertas hay en Navarra?» contestaba con cinco ofertas
 * del CV de la persona. Aquí se cuenta de verdad, por el índice de la ciudad sin tildes
 * (que lleva dentro la provincia: «Tudela, Navarra»); la columna province está vacía.
 */
import { consultaConMargen, consultaGuardada } from "@/lib/consulta-guardada";
import { ACCENT_FROM, ACCENT_TO, formasDeCiudad } from "@/lib/job-search/ciudad-busqueda";
import { expandirPuesto } from "@/lib/job-search/sinonimos-puesto";

/** ¿Pregunta cuántas ofertas hay? */
export const pideContarOfertas = (mensaje: string) =>
  /\bcu[aá]nt[oa]s?\s+(\S+\s+){0,2}?(ofertas?|vacantes?|empleos|puestos|trabajos)\b/i.test(mensaje || "");

/** null si no se ha podido contar a tiempo. */
export function contarOfertasEn(lugar: string, puesto = "", pais = "es"): Promise<number | null> {
  const formas = formasDeCiudad(lugar).map((f) => `%${f}%`);
  if (!formas.length) return Promise.resolve(null);
  // "camarero" → "camarer": así entran «Camarera» y «Camarero/a».
  const titulos = puesto ? expandirPuesto(puesto).map((p) => `%${p.replace(/[oa]s?$/i, "")}%`) : [];
  const clave = `ofertas-en:v1:${pais}:${lugar}:${puesto}`.toLowerCase();
  return consultaGuardada(clave, async () => {
    const [fila] = await consultaConMargen<{ n: number }>(
      `SELECT count(*)::int AS n FROM "JobListing"
       WHERE "isActive" = true AND LOWER(country) = $1
         AND translate(city, '${ACCENT_FROM}', '${ACCENT_TO}') ILIKE ANY($2)
         ${titulos.length ? "AND title ILIKE ANY($3)" : ""}`,
      titulos.length ? [pais.toLowerCase(), formas, titulos] : [pais.toLowerCase(), formas], 8000);
    return fila.n;
  }, { frescoMs: 3600 * 1000, ttlS: 86400 });
}
