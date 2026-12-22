// UN SOLO DISEÑO EN TODA LA APP (22 dic 2026, Michel: «las casillas están en blanco…
// hace falta una unificación de diseño para que toda la aplicación sea igual»).
//
// Las casillas de escribir solo se pintaban de oscuro si el código decía su tipo
// (type="text"…). Las 36 que no lo decían y las de fecha salían en blanco, con el
// aspecto de fábrica del navegador: alta de empresa, currículum, perfil, candidaturas…
//
// Se recorre toda la app en móvil, con una cuenta de candidato y otra de empresa, y se
// mide el color de fondo de cada casilla, desplegable y botón que se ve. Si uno sale
// claro (sin ser un botón de color de la marca), falla. No se pulsa ni se manda nada.
import path from "node:path";
import { createRequire } from "node:module";
import { WEB, sesion, cookies } from "./web-pruebas.mjs";

const req = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = req("playwright");

const CANDIDATO = [
  "/app", "/app/buscar", "/app/guardados", "/app/pipeline", "/app/envios", "/app/perfil", "/app/salarios",
  "/app/reviews", "/app/referidos", "/app/curriculum", "/app/entrevistas", "/app/formacion", "/app/formacion/mis-cursos",
  "/app/explorar", "/app/emigrar", "/app/au-pair", "/app/empresas", "/app/notificaciones", "/app/ayuda", "/app/gusi",
  "/app/bienvenida", "/app/mariposa",
];
const EMPRESA = ["/empresas", "/empresas/alta", "/empresas/candidatos", "/empresas/publicar", "/empresas/entrevistas?nueva=1", "/empresas/equipo"];
const SIN_CUENTA = ["/", "/auth/login", "/auth/registro", "/auth/recuperar", "/precios", "/empresas", "/empresas/alta"];

/** En la página: los controles que se ven con el fondo claro. */
export function controlesClaros() {
  const luz = (c) => {
    const m = c.match(/[\d.]+/g)?.map(Number) || [];
    const [r, g, b, a = 1] = m;
    return a < 0.35 ? null : { luz: (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255, gris: Math.max(r, g, b) - Math.min(r, g, b) < 40 };
  };
  const malos = [];
  let vistos = 0;
  for (const el of document.querySelectorAll("input, select, textarea, button, [role=textbox], [contenteditable=true]")) {
    if (["hidden", "range", "file"].includes(el.type)) continue;
    const r = el.getBoundingClientRect();
    const e = getComputedStyle(el);
    if (r.width < 8 || r.height < 8 || e.visibility === "hidden" || e.display === "none" || +e.opacity === 0) continue;
    vistos++;
    // Marcar y elegir: los pinta el navegador, en blanco si la página no se declara oscura.
    const deFabrica = ["checkbox", "radio"].includes(el.type) && e.appearance !== "none" && !/dark/.test(e.colorScheme);
    const l = luz(e.backgroundColor);
    const claro = l && l.gris && l.luz > 0.6 && !["checkbox", "radio"].includes(el.type);
    if (claro || deFabrica) malos.push(`${el.tagName.toLowerCase()}${el.type ? `:${el.type}` : ""} «${(el.getAttribute("aria-label") || el.placeholder || el.innerText || el.name || "").trim().slice(0, 40)}»`);
  }
  return { malos: [...new Set(malos)], vistos };
}

export async function recorrer({ carpeta, fotos = false, solo = null }) {
  const nav = await chromium.launch({ channel: "msedge" });
  const salida = [];
  try {
    const grupos = [["candidato", "cand-esencial@example.com", CANDIDATO], ["empresa", "empresa-a@example.com", EMPRESA], ["sin cuenta", null, SIN_CUENTA]];
    for (const [quien, cuenta, rutas] of grupos) {
      const ctx = await nav.newContext({ viewport: { width: 390, height: 844 } });
      if (cuenta) await ctx.addCookies(cookies(await sesion(cuenta)));
      const cola = rutas.filter((r) => !solo || solo.test(r));
      const uno = async () => {
        const pg = await ctx.newPage();
        while (cola.length) {
          const ruta = cola.shift();
          try {
            await pg.goto(WEB + ruta, { waitUntil: "domcontentloaded", timeout: 120000 });
            await pg.waitForLoadState("networkidle", { timeout: 9000 }).catch(() => {});
            await pg.waitForTimeout(700);
            const r = await pg.evaluate(controlesClaros);
            salida.push({ quien, ruta, final: new URL(pg.url()).pathname, ...r });
            if (fotos || r.malos.length) await pg.screenshot({ path: path.join(carpeta, `casillas-${quien.replace(" ", "-")}${ruta.replace(/[/?=]/g, "_")}.png`), fullPage: true }).catch(() => {});
          } catch (e) { salida.push({ quien, ruta, malos: [`no se pudo mirar: ${e.message.slice(0, 80)}`], vistos: 0 }); }
        }
        await pg.close();
      };
      await Promise.all([uno(), uno(), uno()]);
      await ctx.close();
    }
  } finally { await nav.close(); }
  return salida;
}

export async function probarCasillas({ apunta, carpeta }) {
  const G = "casillas";
  const r = await recorrer({ carpeta: path.join(carpeta, "capturas") });
  const malas = r.filter((x) => x.malos.length);
  const total = r.reduce((n, x) => n + x.vistos, 0);
  apunta(G, `ninguna casilla ni botón en blanco en ${r.length} pantallas`, malas.length === 0 && total > 100,
    malas.length ? malas.slice(0, 4).map((x) => `${x.quien} ${x.ruta}: ${x.malos.slice(0, 2).join(", ")}`).join(" | ") : `${total} controles mirados`);
}
