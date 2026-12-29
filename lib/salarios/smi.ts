/**
 * lib/salarios/smi.ts — Salario mínimo en España, a jornada completa y en bruto.
 *
 * CAMBIA SOLO EL 1 DE ENERO (29 dic 2026). Se elige por la fecha de Madrid en el
 * momento de preguntar, no al arrancar: el servidor puede llevar semanas en
 * marcha. Cuando salga en el BOE el del año siguiente, se añade una línea.
 *   2026 → RD de febrero de 2026 · 2027 → RD 1013/2026 (BOE-A-2026-24189)
 */
type Smi = { mes14: number; dia: number; horaHogar: number };
const POR_ANIO: Record<number, Smi> = {
  2026: { mes14: 1221, dia: 40.7, horaHogar: 9.55 },
  2027: { mes14: 1286, dia: 42.87, horaHogar: 10.06 },
};

export const anioMadrid = (cuando: Date = new Date()) => Number(new Intl.DateTimeFormat("en-US", { timeZone: "Europe/Madrid", year: "numeric" }).format(cuando));

export function smi(cuando: Date = new Date()): Smi & { anio: number; anual: number } {
  const hoy = anioMadrid(cuando);
  const anios = Object.keys(POR_ANIO).map(Number).sort((a, b) => a - b);
  // Si el del año en curso aún no está puesto, rige el último publicado (se prorroga por ley).
  const anio = anios.filter((a) => a <= hoy).at(-1) ?? anios[0];
  return { ...POR_ANIO[anio], anio, anual: POR_ANIO[anio].mes14 * 14 };
}
