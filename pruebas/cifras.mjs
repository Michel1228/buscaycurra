// LAS CIFRAS QUE CAMBIAN CADA AÑO — pruebas del banco (29 dic 2026).
//
// El salario mínimo estaba escrito a mano en cuatro sitios y había que acordarse de cambiarlo.
// Ahora sale de lib/salarios/smi.ts según la fecha de Madrid. Aquí se mira que cambie a las
// 00:00 de Madrid del 1 de enero (y no a las 00:00 del servidor, que va en UTC), que Guzzi, las
// au pair y los países digan la misma cifra, y que ninguna moneda lleve una cantidad en euros.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { unlinkSync, writeFileSync } from "node:fs";

export function probarCifras(apunta) {
  writeFileSync(".banco-cifras.ts", `export { smi } from "@/lib/salarios/smi"; export { PAISES, formatearSalario } from "@/lib/paises"; export { TEMAS } from "@/lib/guzzi/prompts"; export { SI_ES_TRABAJO } from "@/lib/au-pair/derechos"; export { sueldoOficial } from "@/lib/salarios/oficial"; export { netoEspana } from "@/lib/salarios/neto";`);
  let M;
  try {
    execFileSync("npx", ["esbuild", ".banco-cifras.ts", "--bundle", "--format=cjs", "--platform=node", "--outfile=.banco-cifras.cjs", "--log-level=error"], { shell: true });
    M = createRequire(import.meta.url)("../.banco-cifras.cjs");
  } finally { for (const f of [".banco-cifras.ts", ".banco-cifras.cjs"]) try { unlinkSync(f); } catch { /* no llegó a crearse */ } }
  const { smi, PAISES, TEMAS, SI_ES_TRABAJO, sueldoOficial, netoEspana } = M;
  const a = smi(new Date("2026-12-31T22:59:00Z")), b = smi(new Date("2026-12-31T23:01:00Z"));
  apunta("cifras", "el salario mínimo cambia a medianoche de Madrid", a.mes14 === 1221 && b.mes14 === 1286 && b.anual === 18004, `${a.anio}: ${a.mes14} € → ${b.anio}: ${b.mes14} € (${b.anual} € al año)`);
  apunta("cifras", "sin el del año nuevo, vale el último publicado", smi(new Date("2031-05-01T12:00:00Z")).anio >= 2027);

  // Como si ya fuera 2027: todo tiene que decir lo mismo.
  const Fecha = globalThis.Date;
  globalThis.Date = class extends Fecha { constructor(...x) { super(...(x.length ? x : ["2027-01-02T10:00:00Z"])); } };
  try {
    const t = TEMAS.derechos.texto + TEMAS.auPair.texto, p = SI_ES_TRABAJO.puntos.join(" ");
    apunta("cifras", "en 2027 Guzzi, las au pair y España dicen 1.286 €", /SMI 2027: 1\.286 €/.test(t) && /con 1\.286 € al mes/.test(t) && !/1\.221/.test(t + p) && /1\.286 €.*18\.004 €/.test(p) && PAISES.ES.salarioMinimo === 1286 && SI_ES_TRABAJO.smiAnual === 18004);
    const s = sueldoOficial("empleada de hogar") ?? sueldoOficial("camarero");
    apunta("cifras", "ningún sueldo medio queda por debajo del mínimo de 2027", s.anual >= 18000, `${s.grupo}: ${s.anual} €`);
  } finally { globalThis.Date = Fecha; }

  // Desde 2027 el salario mínimo no paga IRPF en la nómina; en 24.000 € no cambia más que la cotización.
  const n = [18004, 20000, 24000].map((x) => [netoEspana(x, 2026).irpf, netoEspana(x, 2027).irpf]);
  apunta("cifras", "en 2027 a quien cobra el mínimo no se le quita IRPF", n[0][1] === 0 && n[0][0] > 0 && n[1][1] < n[1][0] && Math.abs(n[2][1] - n[2][0]) < 5, n.map((x) => x.map(Math.round).join(" → ")).join(" | "));

  // 820 «coronas» de salario mínimo en Chequia eran euros con otro símbolo: en euros, un mínimo anda entre 60 y 4.500.
  const raros = Object.values(PAISES).filter((x) => x.moneda !== "VES").map((x) => [x.codigo, x.salarioMinimo / x.tasaCambioEUR, x.salarioMedio / x.salarioMinimo]).filter(([, e, r]) => e < 60 || e > 4600 || r < .5 || r > 6);   // en Guatemala y Honduras la media real queda por debajo del mínimo
  apunta("cifras", "cada país, en su moneda", raros.length === 0, raros.map(([c, e, r]) => `${c}: ${Math.round(e)} € y medio ${r.toFixed(1)} veces`).join(", "));
}
