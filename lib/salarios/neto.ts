/**
 * lib/salarios/neto.ts — De sueldo bruto a neto en España.
 *
 * POR QUÉ (22 dic 2026). La calculadora de /app/salarios aplicaba los tramos del
 * IRPF al bruto entero, sin el mínimo personal ni la reducción por rendimientos
 * del trabajo: con 18.000 € decía 13.160 € netos, y son unos 15.900 €. Ahora
 * sigue el procedimiento de retenciones de Hacienda (Reglamento del IRPF, arts.
 * 80-86, y art. 20 de la Ley 35/2006) para una persona sola, sin hijos y con
 * contrato indefinido. Es una aproximación: hijos, discapacidad, contrato
 * temporal o Navarra y País Vasco (hacienda propia) la cambian algo.
 */

const TRAMOS: Array<[hasta: number, tipo: number]> = [
  [12450, 0.19], [20200, 0.24], [35200, 0.30], [60000, 0.37], [300000, 0.45], [Infinity, 0.47],
];
/** Lo que paga la persona: 4,70 % contingencias comunes, 1,55 % paro, 0,10 % formación y 0,15 % MEI. */
const COTIZACION = 0.065;
const BASE_MAXIMA_ANUAL = 61214.4;
const MINIMO_PERSONAL = 5550;
/** Hasta aquí no se retiene nada a una persona sin hijos (art. 81 del Reglamento). */
const SIN_RETENCION = 15876;

const cuota = (base: number) => {
  let total = 0, desde = 0;
  for (const [hasta, tipo] of TRAMOS) {
    if (base <= desde) break;
    total += (Math.min(base, hasta) - desde) * tipo;
    desde = hasta;
  }
  return total;
};

const reduccionTrabajo = (neto: number) =>
  neto <= 14852 ? 7302
  : neto <= 17673.52 ? 7302 - 1.75 * (neto - 14852)
  : neto <= 19747.5 ? 2364.34 - 1.14 * (neto - 17673.52)
  : 0;

export interface SueldoNeto { bruto: number; irpf: number; seguridadSocial: number; neto: number }

export function netoEspana(bruto: number): SueldoNeto {
  const seguridadSocial = Math.min(bruto, BASE_MAXIMA_ANUAL) * COTIZACION;
  const trabajo = bruto - seguridadSocial;
  const base = Math.max(0, trabajo - 2000 - reduccionTrabajo(trabajo));
  let irpf = Math.max(0, cuota(base) - cuota(Math.min(base, MINIMO_PERSONAL)));
  if (bruto <= 35200) irpf = Math.min(irpf, Math.max(0, (bruto - SIN_RETENCION) * 0.43));
  return { bruto, irpf, seguridadSocial, neto: bruto - irpf - seguridadSocial };
}
