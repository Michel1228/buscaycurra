// LLAMAR A GUZZI — las pruebas del banco (19 dic 2026).
//
// Michel: «se puede hablar con texto, pero estamos ofreciendo un servicio que no funciona…
// cuando arregles lo de Guzzi, vas a crear algo aquí que se pueda ejecutar para hacer las
// pruebas antes de subirlas».
//
// Cada caso abre /app/gusi en la web de pruebas como lo vería esa persona (la app de Android
// 1.0.9, la vieja, el navegador) y mira lo mismo que ella: si se abre la llamada, si Guzzi
// habla, si busca ofertas, si se puede colgar y, cuando algo falla, si el chat dice por qué
// en vez de colgarse sin más.
//
// - Simulada (siempre): Google es el de pruebas/gemini-falso.mjs. No gasta nada.
// - Real (--real): una llamada de verdad con la clave gratuita de HUBI y una voz sintética.
//   Gasta una de las pocas llamadas gratis del día.
import { writeFileSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { createRequire } from "node:module";
import { WEB, sesion, cookies } from "./web-pruebas.mjs";
import { engancharGeminiFalso, marcasNuevas } from "./gemini-falso.mjs";

const req = createRequire(path.join(process.cwd(), "package.json"));
const { chromium } = req("playwright");

const UA_ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
const UA_IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 26_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
// Con ciudad: sin ella Guzzi pregunta primero dónde (lo correcto) y no busca.
const FRASE = "Hola Guzzi. Busco trabajo de camarero en Madrid. ¿Qué ofertas hay?";

/** Una voz de candidato en español con la voz de Windows (wav de 16 bits). */
function vozCandidato(carpeta) {
  // Se rehace cada vez: así siempre dice la FRASE de ahora.
  const wav = path.join(carpeta, "voz-candidato.wav");
  const ps = `Add-Type -AssemblyName System.Speech
$s = New-Object System.Speech.Synthesis.SpeechSynthesizer
$v = $s.GetInstalledVoices() | Where-Object { $_.VoiceInfo.Culture.Name -like 'es-*' } | Select-Object -First 1
if ($v) { $s.SelectVoice($v.VoiceInfo.Name) }
$f = New-Object System.Speech.AudioFormat.SpeechAudioFormatInfo(48000, [System.Speech.AudioFormat.AudioBitsPerSample]::Sixteen, [System.Speech.AudioFormat.AudioChannel]::Mono)
$s.SetOutputToWaveFile('${wav.replace(/'/g, "''")}', $f)
$s.Speak('${FRASE}')
$s.Dispose()`;
  spawnSync("powershell", ["-NoProfile", "-Command", ps], { stdio: "ignore" });
  return existsSync(wav) ? wav : null;
}

async function navegador(wav, enBucle) {
  const args = ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream", "--autoplay-policy=no-user-gesture-required"];
  if (wav) args.push(`--use-file-for-fake-audio-capture=${wav}${enBucle ? "" : "%noloop"}`);
  return chromium.launch({ channel: "msedge", args });
}

/**
 * Abre /app/gusi como lo vería una persona.
 * como: "android" (app 1.0.9) | "android-viejo" (app 1.0.8 o antes) | "iphone" (app) | "web" (navegador del ordenador)
 * permiso: si ya aceptó el aviso de la primera llamada (a dónde va su voz).
 * El motor de Safari de aquí no trae audio ni micrófono: el iPhone se prueba con Edge
 * haciéndose pasar por la app, y con window.__audio y window.__micro se le corta como hace iOS.
 */
async function abrir(nav, s, { como = "android", microDenegado = false, falso = null, marcas = null, permiso = true } = {}) {
  const movil = como !== "web";
  const ctx = await nav.newContext({
    viewport: movil ? { width: 390, height: 844 } : { width: 1280, height: 900 },
    ...(movil ? { userAgent: como === "iphone" ? UA_IPHONE : UA_ANDROID + (como === "android" ? " BuscayCurra-Android/1.0.9" : "") } : {}),
    permissions: ["microphone"],
  });
  await ctx.addCookies(cookies(s));
  await ctx.addInitScript(() => localStorage.removeItem("guzzi-escenario"));
  if (permiso) await ctx.addInitScript(() => localStorage.setItem("guzzi-llamada-permiso", "prueba"));
  if (como === "iphone") await ctx.addInitScript(() => {
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "ios", Plugins: {} };
    window.webkit = { messageHandlers: { bridge: { postMessage() {} } } }; // por esto sabe Capacitor que es un iPhone
    const Audio = window.AudioContext;
    window.AudioContext = class extends Audio { constructor(...a) { super(...a); window.__audio = this; } };
    const pedir = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (c) => (window.__micro = await pedir(c));
  });
  else if (movil) await ctx.addInitScript(() => {
    window.Capacitor = { isNativePlatform: () => true, getPlatform: () => "android", Plugins: {} };
    window.androidBridge = { postMessage() {} };
  });
  if (microDenegado) await ctx.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = () => Promise.reject(new DOMException("Permission denied", "NotAllowedError"));
  });
  const p = await ctx.newPage();
  if (falso) await engancharGeminiFalso(p, falso, marcas);
  await p.goto(WEB + "/app/gusi", { waitUntil: "load", timeout: 240000 });
  await p.getByRole("button", { name: "Llamar a Guzzi" }).first().waitFor({ timeout: 120000 });
  await p.waitForTimeout(1200);
  return { ctx, p };
}

const pantalla = (p) => p.locator("[aria-label='Llamada con Guzzi']");
const chat = (p) => p.locator("body").innerText();
async function esperarTexto(p, texto, ms) {
  return p.waitForFunction((t) => document.body.innerText.includes(t), texto, { timeout: ms }).then(() => true).catch(() => false);
}
/** Guzzi saluda EN LA LLAMADA (en el chat, «Soy Guzzi» ya sale antes de llamar). */
const saludaEnLlamada = (p) => pantalla(p).getByText(/Soy Guzzi/).waitFor({ timeout: 15000 }).then(() => true).catch(() => false);
async function minutos(s) {
  const r = await fetch(WEB + "/api/gusi/llamada", { headers: { Authorization: `Bearer ${s.access_token}` } });
  return (await r.json()).minutos;
}

export async function probarLlamada({ apunta, carpeta, real = false }) {
  const G = "llamada";
  const s = await sesion("cand-esencial@example.com");
  const wav = vozCandidato(carpeta);
  const captura = (p, nombre) => p.screenshot({ path: path.join(carpeta, "capturas", `llamada-${nombre}.png`) }).catch(() => {});

  const nav = await navegador(wav, true);
  try {
    // 1. La llamada entera en la app de Android 1.0.9, con el Google de mentira.
    {
      const marcas = marcasNuevas();
      const min0 = await minutos(s);
      const { ctx, p } = await abrir(nav, s, { falso: "normal", marcas });
      await p.getByRole("button", { name: "Llamar a Guzzi" }).first().click();
      const abierta = await pantalla(p).waitFor({ timeout: 10000 }).then(() => true).catch(() => false);
      apunta(G, "Android 1.0.9: al tocar «Llamar» se abre la pantalla de llamada", abierta, abierta ? "abierta" : "no se abre");
      const estados = new Set();
      let saludo = false;
      for (let i = 0; i < 60 && !marcas.respuestasHerramienta.length; i++) {
        estados.add(await pantalla(p).locator("p").nth(1).innerText().catch(() => ""));
        if (!saludo && /Soy Guzzi/.test(await pantalla(p).innerText().catch(() => ""))) { saludo = true; await captura(p, "1-saludo"); }
        await p.waitForTimeout(500);
      }
      const herramientas = marcas.setup?.tools?.[0]?.functionDeclarations?.map((f) => f.name) || [];
      apunta(G, "conecta con la configuración del servidor (modelo, voz, buscar_ofertas)", !!marcas.setup?.model && herramientas.includes("buscar_ofertas"), marcas.setup ? `${marcas.setup.model}; ${herramientas.join(", ")}` : "no llegó a conectar");
      apunta(G, "Guzzi saluda y se lee en pantalla", saludo, saludo ? "«Soy Guzzi» en los subtítulos" : "sin saludo");
      apunta(G, "se ve cuándo habla Guzzi y cuándo escucha", estados.has("Guzzi está hablando") && estados.has("Te escucho"), [...estados].filter(Boolean).join(" | "));
      apunta(G, "el micrófono manda tu voz", marcas.audiosRecibidos > 25 && marcas.audiosConVoz >= 10, `${marcas.audiosRecibidos} trozos, ${marcas.audiosConVoz} con voz`);
      const resp = marcas.respuestasHerramienta[0]?.functionResponses?.[0]?.response;
      apunta(G, "busca ofertas de verdad en la base y se las da a Guzzi", Array.isArray(resp?.ofertas) && resp.ofertas.length > 0, resp ? `${resp.ofertas?.length ?? 0} ofertas, total ${resp.total}` : "no buscó");
      await esperarTexto(p, "Te he encontrado", 8000);
      const enPantalla = await pantalla(p).locator("[aria-label='Ofertas de la llamada'] p.font-semibold").count().catch(() => 0);
      apunta(G, "las ofertas salen en la pantalla de la llamada", enPantalla > 0, `${enPantalla} en pantalla`);
      await captura(p, "2-ofertas");
      await p.getByRole("button", { name: "Colgar" }).first().click();
      await p.waitForTimeout(1500);
      const texto = await chat(p);
      apunta(G, "colgar cierra la llamada", await pantalla(p).count() === 0, `pantalla ${await pantalla(p).count()}`);
      apunta(G, "lo hablado queda en el chat con «Llamada terminada»", /Llamada terminada · \d+:\d\d/.test(texto) && /Soy Guzzi/.test(texto) && /camarero/i.test(texto), (texto.match(/Llamada terminada[^\n]*/) || ["sin «Llamada terminada»"])[0]);
      await captura(p, "3-chat-despues");
      const min1 = await minutos(s);
      apunta(G, "se descuenta solo lo hablado", min1 >= min0 - 1 && min1 <= min0, `${min0} → ${min1} min`);
      await ctx.close();
    }

    // 1b. Una persona normal, con el plan gratis y en su iPhone (24 dic 2026: al cuñado de Michel no
    //     le salía el botón). Primera llamada: antes se le dice a dónde va su voz y se le pide permiso.
    {
      const gratis = await sesion("cand-gratis@example.com");
      const marcas = marcasNuevas();
      const { ctx, p } = await abrir(nav, gratis, { como: "iphone", falso: "normal", marcas, permiso: false });
      const boton = p.getByRole("button", { name: "Llamar a Guzzi" }).first();
      apunta(G, "iPhone, plan gratis: sale el botón «Llamar» y se ve entero", await boton.isVisible() && (await boton.boundingBox())?.x + (await boton.boundingBox())?.width <= 390, "visible");
      await captura(p, "iphone-1-boton");
      const aviso = p.getByRole("dialog", { name: "Antes de llamar a Guzzi" });
      await boton.click();
      const sale = await aviso.waitFor({ timeout: 5000 }).then(() => true).catch(() => false);
      const dice = sale ? await aviso.innerText() : "";
      apunta(G, "iPhone: antes de la primera llamada dice que la voz va a Google y pide permiso", sale && /Google \(Gemini\)/.test(dice) && /Te quedan 3 minutos/.test(dice) && marcas.conexiones === 0, sale ? (dice.match(/Te quedan[^.]*/) || ["sin minutos"])[0] : "no sale el aviso");
      await captura(p, "iphone-2-permiso");
      if (sale) await p.getByRole("button", { name: "Ahora no" }).click();
      await p.waitForTimeout(800);
      apunta(G, "iPhone: con «Ahora no» no se llama ni se manda nada", marcas.conexiones === 0 && await aviso.count() === 0 && await pantalla(p).count() === 0, `${marcas.conexiones} conexiones`);
      await boton.click();
      await p.getByRole("button", { name: "Aceptar y llamar" }).click({ timeout: 5000 }).catch(() => {});
      const saluda = await saludaEnLlamada(p);
      apunta(G, "iPhone: al aceptar, Guzzi coge la llamada y saluda", saluda && marcas.conexiones === 1, saluda ? "«Soy Guzzi»" : "no saluda");
      // iOS para el audio (entra una llamada, Siri, otra app): tiene que volver solo.
      await p.evaluate(() => window.__audio?.suspend());
      await p.waitForTimeout(1200);
      const audio = await p.evaluate(() => window.__audio?.state);
      const antes = marcas.audiosRecibidos;
      await p.waitForTimeout(1000);
      apunta(G, "iPhone: si el móvil para el audio, la llamada sigue sola", audio === "running" && marcas.audiosRecibidos > antes, `audio «${audio}», ${marcas.audiosRecibidos - antes} trozos de voz en 1 s`);
      // Y si se queda el micrófono, se cuelga y se dice por qué.
      await p.evaluate(() => window.__micro?.getAudioTracks()[0].dispatchEvent(new Event("ended")));
      const cortado = await esperarTexto(p, "El móvil ha cortado el micrófono", 4000);
      apunta(G, "iPhone: si otra app se queda el micrófono, cuelga y dice por qué", cortado && await pantalla(p).count() === 0, cortado ? "lo dice en el chat" : "no dice nada");
      if (await pantalla(p).count()) await p.getByRole("button", { name: "Colgar" }).first().click();
      // La segunda vez no vuelve a preguntar.
      await p.waitForTimeout(800);
      await boton.click();
      const directo = await pantalla(p).waitFor({ timeout: 8000 }).then(() => true).catch(() => false);
      apunta(G, "iPhone: la segunda vez llama sin volver a preguntar", directo && await aviso.count() === 0, directo ? "llama" : "no llama");
      await p.getByRole("button", { name: "Colgar" }).first().click().catch(() => {});
      await ctx.close();
    }

    // 2. Lo que puede salir mal: siempre se tiene que ver en el chat el porqué y qué hacer.
    const casos = [
      { nombre: "Google sin cupo (lo del 18 dic)", falso: "sin-cupo", espera: "Ahora mismo Guzzi no puede coger llamadas" },
      { nombre: "se corta a media llamada", falso: "corte", espera: "Se ha cortado la llamada" },
      { nombre: "el servidor no da pase (tope del día, sin minutos…)", falso: "normal", noDaPase: true, espera: "MOTIVO DE PRUEBA" },
      { nombre: "micrófono sin permiso en el móvil", falso: "normal", microDenegado: true, espera: "Ajustes › Aplicaciones › BuscayCurra › Permisos › Micrófono" },
      { nombre: "micrófono sin permiso en el iPhone", como: "iphone", falso: "normal", microDenegado: true, espera: "Ajustes › BuscayCurra › Micrófono" },
      { nombre: "app de Android vieja (1.0.8)", como: "android-viejo", falso: "normal", espera: "versión 1.0.9" },
    ];
    for (const c of casos) {
      const marcas = marcasNuevas();
      const { ctx, p } = await abrir(nav, s, { como: c.como || "android", falso: c.falso, marcas, microDenegado: c.microDenegado });
      if (c.noDaPase) await p.route("**/api/gusi/llamada", (r) => r.request().method() === "POST"
        ? r.fulfill({ status: 429, contentType: "application/json", body: JSON.stringify({ error: "MOTIVO DE PRUEBA: hoy no se puede llamar." }) })
        : r.continue());
      await p.getByRole("button", { name: "Llamar a Guzzi" }).first().click();
      const visto = await esperarTexto(p, c.espera, 15000);
      await p.waitForTimeout(800);
      const texto = await chat(p);
      apunta(G, `si falla «${c.nombre}», el chat dice por qué`, visto && await pantalla(p).count() === 0 && !/Vas demasiado rápido/.test(texto),
        visto ? `«${(texto.split("\n").find((l) => l.includes(c.espera)) || c.espera).slice(0, 110)}»` : `no sale «${c.espera}»`);
      await captura(p, `fallo-${c.falso}${c.microDenegado ? "-micro" : ""}${c.como ? "-" + c.como : ""}${c.noDaPase ? "-sinpase" : ""}`);
      await ctx.close();
    }

    // 3. Desde el navegador del ordenador también.
    {
      const marcas = marcasNuevas();
      const { ctx, p } = await abrir(nav, s, { como: "web", falso: "normal", marcas });
      await p.getByRole("button", { name: "Llamar a Guzzi" }).first().click();
      const saludo = await saludaEnLlamada(p);
      // Una llamada de 0 s no deja «Llamada terminada» (a propósito): se habla un poco antes de colgar.
      await p.waitForTimeout(2500);
      await p.getByRole("button", { name: "Colgar" }).first().click().catch(() => {});
      const fin = await esperarTexto(p, "Llamada terminada", 5000);
      const cerrada = await pantalla(p).count() === 0;
      apunta(G, "en el navegador del ordenador también llama, habla y cuelga", saludo && fin && cerrada, `${saludo ? "saluda" : "no saluda"}, ${cerrada ? "se cierra" : "sigue abierta"}, ${fin ? "«Llamada terminada»" : "sin «Llamada terminada»"}`);
      await captura(p, "web-despues");
      await ctx.close();
    }
  } finally {
    await nav.close();
  }

  // 4. De verdad con Google (solo con --real).
  if (!real) return;
  if (!wav) { apunta(G, "llamada REAL", false, "no se pudo hacer la voz del candidato (voces de Windows)"); return; }
  const navReal = await navegador(wav, false);
  try {
    const { ctx, p } = await abrir(navReal, s);
    const m = { setup: 0, audios: 0, primerAudio: 0, herramientas: 0, cierre: "" };
    p.on("websocket", (ws) => {
      if (!ws.url().includes("generativelanguage")) return;
      ws.on("framesent", (f) => { if (String(f.payload).includes("toolResponse")) m.herramientas++; });
      ws.on("framereceived", (f) => {
        const t = typeof f.payload === "string" ? f.payload : Buffer.from(f.payload).toString();
        if (t.includes("setupComplete") && !m.setup) m.setup = Date.now();
        if (t.includes("inlineData")) { m.audios++; if (!m.primerAudio) m.primerAudio = Date.now(); }
      });
      ws.on("close", () => { m.cierre = m.cierre || "cerrada"; });
    });
    const t0 = Date.now();
    await p.getByRole("button", { name: "Llamar a Guzzi" }).first().click();
    let subtitulos = "";
    for (let i = 0; i < 45 && (!m.herramientas || m.audios < 40); i++) {
      subtitulos = await pantalla(p).innerText().catch(() => subtitulos);
      await p.waitForTimeout(1000);
    }
    await captura(p, "real-1");
    await p.getByRole("button", { name: "Colgar" }).first().click().catch(() => {});
    await p.waitForTimeout(1500);
    const texto = await chat(p);
    apunta(G, "REAL: conecta con Google", m.setup > 0, m.setup ? `a ${m.setup - t0} ms del toque` : `sin conexión${/no puede coger llamadas/.test(texto) ? " (Google sin cupo)" : ""}`);
    apunta(G, "REAL: Guzzi contesta con voz", m.audios > 5, `${m.audios} trozos; primera voz a ${m.primerAudio ? m.primerAudio - t0 : "-"} ms del toque`);
    apunta(G, "REAL: te entiende y busca ofertas", m.herramientas >= 1, `${m.herramientas} búsqueda(s)`);
    apunta(G, "REAL: queda en el chat", /Llamada terminada/.test(texto), (texto.match(/Llamada terminada[^\n]*/) || ["no"])[0]);
    writeFileSync(path.join(carpeta, "llamada-real-chat.txt"), texto);
    await ctx.close();
  } finally {
    await navReal.close();
  }
}
