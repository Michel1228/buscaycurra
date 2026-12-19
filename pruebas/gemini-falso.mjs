// Un Gemini Live de mentira para el banco de pruebas (19 dic 2026).
//
// Se engancha al navegador de pruebas con page.routeWebSocket: la web cree que habla con
// Google, pero contesta esto. Así se prueba la llamada con Guzzi entera (pantalla, micrófono,
// voz, subtítulos, búsqueda de ofertas, colgar) y cada fallo de Google, sin gastar cupo y
// las veces que haga falta.
//
// Modos:
//  - "normal":   saluda, te oye, busca ofertas con la herramienta y te contesta.
//  - "sin-cupo": Google cierra al empezar con 1011 «quota» (lo que pasó el 18 dic).
//  - "corte":    saluda y a los 2,5 s se corta la conexión.

export const URL_GEMINI = /generativelanguage\.googleapis\.com/;

/** Voz de mentira: PCM de 16 bits a 24 kHz (lo que manda Google), en base64. */
function voz(segundos) {
  const n = Math.round(24000 * segundos);
  const b = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) {
    const v = Math.sin((2 * Math.PI * 180 * i) / 24000) * (0.6 + 0.4 * Math.sin((2 * Math.PI * 3 * i) / 24000));
    b.writeInt16LE(Math.round(v * 8000), i * 2);
  }
  return b.toString("base64");
}

/** Lo fuerte que suena un trozo del micrófono que manda la web (0 a 1). */
function fuerza(b64) {
  const b = Buffer.from(b64, "base64");
  const n = b.length >> 1;
  let s = 0;
  for (let i = 0; i < n; i += 4) { const v = b.readInt16LE(i * 2); s += v * v; }
  return Math.sqrt(s / Math.max(1, Math.ceil(n / 4))) / 32768;
}

export function marcasNuevas() {
  return { conexiones: 0, setup: null, textos: [], audiosRecibidos: 0, audiosConVoz: 0, respuestasHerramienta: [], cierres: [] };
}

export async function engancharGeminiFalso(page, modo, marcas) {
  await page.routeWebSocket(URL_GEMINI, (ws) => {
    marcas.conexiones++;
    // Google manda los mensajes en binario: así se prueba también la lectura de binarios.
    const mandar = (m) => ws.send(Buffer.from(JSON.stringify(m)));
    const cerrar = (code, reason) => { marcas.cierres.push(code); ws.close({ code, reason }); };
    const hablar = (texto, segundos) => {
      for (let i = 0; i < Math.max(1, Math.round(segundos / 0.25)); i++) {
        mandar({ serverContent: { modelTurn: { parts: [{ inlineData: { mimeType: "audio/pcm;rate=24000", data: voz(0.25) } }] } } });
      }
      mandar({ serverContent: { outputTranscription: { text: texto } } });
      mandar({ serverContent: { turnComplete: true } });
    };
    let pidio = false;
    ws.onMessage((crudo) => {
      const m = JSON.parse(typeof crudo === "string" ? crudo : crudo.toString());
      if (m.setup) {
        marcas.setup = m.setup;
        if (modo === "sin-cupo") return cerrar(1011, "You exceeded your current quota, please check your plan and billing details.");
        return mandar({ setupComplete: {} });
      }
      if (m.clientContent) {
        const texto = m.clientContent.turns?.[0]?.parts?.[0]?.text || "";
        marcas.textos.push(texto);
        if (texto === "Hola") {
          hablar("¡Hola! Soy Guzzi. Cuéntame qué trabajo buscas y dónde.", 1.5);
          if (modo === "corte") setTimeout(() => cerrar(1011, "Internal error encountered."), 2500);
        }
        return;
      }
      if (m.realtimeInput?.audio) {
        marcas.audiosRecibidos++;
        if (fuerza(m.realtimeInput.audio.data) > 0.01) marcas.audiosConVoz++;
        // Cuando ya te ha oído un rato (unos 0,4 s de voz), «entiende» lo que pides y busca.
        if (modo === "normal" && marcas.audiosConVoz >= 10 && !pidio) {
          pidio = true;
          mandar({ serverContent: { inputTranscription: { text: "Busco trabajo de camarero." } } });
          mandar({ toolCall: { functionCalls: [{ id: "prueba-1", name: "buscar_ofertas", args: { puesto: "camarero", ciudad: "" } }] } });
        }
        return;
      }
      if (m.toolResponse) {
        marcas.respuestasHerramienta.push(m.toolResponse);
        hablar("Te he encontrado unas ofertas de camarero. Te las dejo en el chat.", 2);
      }
    });
  });
}
