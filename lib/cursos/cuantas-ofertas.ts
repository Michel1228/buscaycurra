/** Hasta cuántas ofertas se cuentan en el aviso de un curso (contarlas todas tarda más de un minuto). */
export const TOPE_OFERTAS = 200;

/** "Más de 200 ofertas", "37 ofertas" o "1 oferta". */
export function cuantasOfertas(total: number): string {
  if (total > TOPE_OFERTAS) return `Más de ${TOPE_OFERTAS} ofertas`;
  return `${total} oferta${total === 1 ? "" : "s"}`;
}
