// BANCO DE PRUEBAS — lo que se pasa en este ordenador ANTES de subir nada (19 dic 2026).
//
// Michel: «cuando vayamos a meter algo nuevo, lo vamos a hacer y a probar desde aquí».
// Regla: si el banco no sale todo en verde, no se despliega ni se manda a las tiendas.
// Cada cosa nueva que se haga añade aquí sus pruebas.
//
// Uso, desde la raíz del repositorio (o con «Probar BuscayCurra.cmd» del escritorio):
//   node pruebas/banco.mjs                tipos + sello + llamada con Google de mentira (no gasta nada)
//   node pruebas/banco.mjs --real         … y una llamada de verdad con Google (gasta cupo gratis)
//   node pruebas/banco.mjs --produccion   … y la clave de voz de producción (sin entrar con ninguna cuenta)
//   node pruebas/banco.mjs --solo=llamada solo una parte (tipos, sello, llamada, guzzi, sabe, avisos, directo, correos, casillas, tutoriales, google, ofertas, cifras, permisos, produccion)
//
// El informe (informe.md) y las capturas van a Escritorio\Pruebas BuscayCurra.
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import os from "node:os";

const args = process.argv.slice(2);
const solo = (args.find((a) => a.startsWith("--solo=")) || "").slice(7);
const REAL = args.includes("--real");
const PRODUCCION = args.includes("--produccion");
const toca = (parte) => (solo ? solo === parte : parte !== "produccion" || PRODUCCION);

const CARPETA = "C:/Users/miche/OneDrive/Escritorio/Pruebas BuscayCurra";
mkdirSync(path.join(CARPETA, "capturas"), { recursive: true });

const resultados = [];
const apunta = (grupo, comprobacion, ok, observado = "") => {
  resultados.push({ grupo, comprobacion, ok, observado });
  console.log(`${ok ? "  OK   " : "  FALLA"} [${grupo}] ${comprobacion}${observado ? " — " + observado : ""}`);
};
const inicio = Date.now();
const titulo = (t) => console.log(`\n▶ ${t}`);

// 1. Que el código compila (TypeScript).
if (toca("tipos")) {
  titulo("Tipos (TypeScript)");
  const r = spawnSync("npx tsc --noEmit -p .", { shell: true, encoding: "utf-8" });
  const errores = (r.stdout + r.stderr).split("\n").filter((l) => /error TS/.test(l));
  apunta("tipos", "el código compila sin errores", r.status === 0, errores.length ? `${errores.length} error(es): ${errores[0].slice(0, 160)}` : "0 errores");
}

// 2. El sello: las comprobaciones de los arreglos de siempre.
if (toca("sello")) {
  titulo("Sello de verificación");
  const r = spawnSync("node scripts/sello-verificacion.mjs", { shell: true, encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
  const salida = r.stdout + r.stderr;
  const pasa = salida.match(/Passed: (\d+)/)?.[1], falla = salida.match(/Failed: (\d+)/)?.[1];
  const malos = salida.split("\n").filter((l) => /❌/.test(l) && !/Failed:/.test(l)).slice(0, 5).map((l) => l.trim().slice(0, 140));
  apunta("sello", "todas las comprobaciones del sello", r.status === 0 && falla === "0", `${pasa ?? "?"} bien, ${falla ?? "?"} mal${malos.length ? ": " + malos.join(" | ") : ""}`);
}

// 2 bis. Las cifras que cambian cada año (salario mínimo, países).
if (toca("cifras")) {
  titulo("Cifras del año");
  try { (await import("./cifras.mjs")).probarCifras(apunta); } catch (e) { apunta("cifras", "las pruebas de las cifras", false, String(e.message).slice(0, 200)); }
}

// 2 ter. La llave pública no abre ninguna tabla.
if (toca("permisos")) {
  titulo("Permisos de la base de datos");
  try { await (await import("./permisos.mjs")).probarPermisos({ apunta }); } catch (e) { apunta("permisos", "las pruebas de los permisos", false, String(e.message).slice(0, 200)); }
}

// 3. En la web de pruebas: la llamada con Guzzi, lo que Guzzi sabe de su usuario y las ofertas
//    de los servicios públicos.
if (toca("llamada") || toca("guzzi") || toca("sabe") || toca("avisos") || toca("directo") || toca("correos") || toca("casillas") || toca("tutoriales") || toca("google") || toca("ofertas")) {
  const { asegurarWebPruebas } = await import("./web-pruebas.mjs");
  let web = null;
  try {
    console.log("\n  … arrancando la web de pruebas (la primera vez tarda un par de minutos)");
    web = await asegurarWebPruebas(CARPETA);
    if (toca("llamada")) {
      titulo(`Llamada con Guzzi${REAL ? " (simulada y REAL)" : " (simulada)"}`);
      const { probarLlamada } = await import("./llamada.mjs");
      await probarLlamada({ apunta, carpeta: CARPETA, real: REAL })
        .catch((e) => apunta("llamada", "las pruebas de la llamada se pudieron hacer", false, e.message.slice(0, 300)));
    }
    if (toca("guzzi")) {
      titulo("Guzzi conoce a su usuario (CV y actividad, en el chat y en la llamada)");
      const { probarGuzziConoce } = await import("./guzzi-conoce.mjs");
      await probarGuzziConoce({ apunta, carpeta: CARPETA })
        .catch((e) => apunta("guzzi", "las pruebas de Guzzi se pudieron hacer", false, e.message.slice(0, 300)));
    }
    if (toca("sabe")) {
      titulo("Guzzi sabe contestar (sueldos, derechos, planes y la aplicación, en el chat y en la llamada)");
      const { probarGuzziSabe } = await import("./guzzi-sabe.mjs");
      await probarGuzziSabe({ apunta })
        .catch((e) => apunta("sabe", "las pruebas de lo que sabe Guzzi se pudieron hacer", false, e.message.slice(0, 300)));
    }
    if (toca("avisos")) {
      titulo("Avisos de Guzzi en el móvil (Firebase, app 1.0.10, envío de alertas)");
      const { probarAvisosMovil } = await import("./avisos-movil.mjs");
      await probarAvisosMovil({ apunta, carpeta: CARPETA, secreto: web.secreto })
        .catch((e) => apunta("avisos", "las pruebas de los avisos se pudieron hacer", false, e.message.slice(0, 300)));
    }
    if (toca("directo")) {
      titulo("Sin correo de la empresa, directo a inscribirse en la oferta");
      const { probarInscribirseDirecto } = await import("./inscribirse-directo.mjs");
      await probarInscribirseDirecto({ apunta, carpeta: CARPETA })
        .catch((e) => apunta("directo", "las pruebas del acceso directo se pudieron hacer", false, e.message.slice(0, 300)));
    }
    if (toca("correos")) {
      titulo("Primero, las ofertas a las que se puede mandar el CV");
      const { probarCorreosOfertas } = await import("./correos-ofertas.mjs");
      await probarCorreosOfertas({ apunta, carpeta: CARPETA })
        .catch((e) => apunta("correos", "las pruebas de los correos se pudieron hacer", false, e.message.slice(0, 300)));
    }
    if (toca("casillas")) {
      titulo("Un solo diseño: ninguna casilla en blanco en toda la app");
      const { probarCasillas } = await import("./casillas.mjs");
      await probarCasillas({ apunta, carpeta: CARPETA })
        .catch((e) => apunta("casillas", "las pruebas de las casillas se pudieron hacer", false, e.message.slice(0, 300)));
    }
    if (toca("tutoriales")) {
      titulo("Los tutoriales en vídeo se encuentran y suenan");
      const { probarTutoriales } = await import("./tutoriales.mjs");
      await probarTutoriales({ apunta, carpeta: CARPETA })
        .catch((e) => apunta("tutoriales", "las pruebas de los tutoriales se pudieron hacer", false, e.message.slice(0, 300)));
    }
    if (toca("google")) {
      titulo("Lo que ve Google de cada oferta");
      const { probarGoogle } = await import("./google.mjs");
      await probarGoogle({ apunta })
        .catch((e) => apunta("google", "las pruebas de lo que ve Google se pudieron hacer", false, e.message.slice(0, 300)));
    }
    if (toca("ofertas")) {
      titulo("Ofertas de los servicios públicos de empleo");
      const { probarOfertasPublicas } = await import("./ofertas-publicas.mjs");
      await probarOfertasPublicas({ apunta, secreto: web.secreto })
        .catch((e) => apunta("ofertas", "las pruebas de las ofertas se pudieron hacer", false, e.message.slice(0, 300)));
    }
  } catch (e) {
    apunta("web", "la web de pruebas arranca", false, e.message.slice(0, 300));
  } finally {
    web?.parar();
  }
}

// 4. Producción: ¿la clave de voz tiene cupo hoy? (No entra con ninguna cuenta.)
if (toca("produccion")) {
  titulo("Producción: clave de voz");
  const cred = readFileSync("C:/Users/miche/OneDrive/Escritorio/CREDENCIALES/todas_las_credenciales.txt", "utf-8");
  const ip = cred.match(/^(?:VPS|IP):\s+(\d+\.\d+\.\d+\.\d+)/m)?.[1];
  const llave = path.join(os.homedir(), ".ssh", "hostinger_openclaw");
  if (!ip) apunta("produccion", "dirección del servidor", false, "no está en el fichero de credenciales");
  else {
    const r = spawnSync("ssh", ["-i", llave, "-o", "BatchMode=yes", "-o", "ConnectTimeout=15", `root@${ip}`, "docker exec -i buscaycurra-nextjs node -"],
      { input: readFileSync(new URL("./clave-voz-produccion.js", import.meta.url)), encoding: "utf-8", timeout: 60000 });
    const salida = (r.stdout + r.stderr).split(ip).join("x.x.x.x").trim();
    apunta("produccion", "Google da pase con la clave de voz", /pase HTTP 200 ok/.test(salida), (salida.match(/pase HTTP[^\n]*/) || [salida.slice(0, 160)])[0]);
    apunta("produccion", "Guzzi contesta con voz (hay cupo)", /turno completo/.test(salida), (salida.match(/Gemini Live:[^\n]*/) || ["sin respuesta"])[0].slice(0, 200));
  }
}

// Informe.
const malos = resultados.filter((r) => !r.ok);
const fecha = new Date().toLocaleString("es-ES", { timeZone: "Europe/Madrid" });
const veredicto = malos.length ? `NO SUBIR: ${malos.length} prueba(s) fallan` : "TODO EN VERDE: se puede subir";
const md = [
  `# Banco de pruebas — ${fecha}`,
  "",
  `**${veredicto}** · ${resultados.length - malos.length} de ${resultados.length} bien · ${Math.round((Date.now() - inicio) / 1000)} s`,
  `Modo: ${[solo ? `solo ${solo}` : "completo", REAL && "llamada real", PRODUCCION && "producción"].filter(Boolean).join(", ")}`,
  "",
  "| | Parte | Comprobación | Lo que se vio |",
  "|---|---|---|---|",
  ...resultados.map((r) => `| ${r.ok ? "✅" : "❌"} | ${r.grupo} | ${r.comprobacion} | ${String(r.observado).replace(/\|/g, "/").replace(/\n/g, " ")} |`),
  "",
  "Capturas en la carpeta «capturas».",
].join("\n");
writeFileSync(path.join(CARPETA, "informe.md"), md);
console.log(`\n${"═".repeat(60)}\n  ${veredicto} (${resultados.length - malos.length}/${resultados.length})\n  Informe: ${path.join(CARPETA, "informe.md")}\n${"═".repeat(60)}`);
process.exitCode = malos.length ? 1 : 0;
