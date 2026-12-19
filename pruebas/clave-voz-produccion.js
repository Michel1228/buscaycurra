// Se ejecuta DENTRO del contenedor de producción (lo lanza pruebas/banco.mjs --produccion por SSH).
// ¿La clave de voz tiene cupo? Pase de un uso + Gemini Live + «Hola» + primera voz de Guzzi.
// No entra con ninguna cuenta ni toca contadores: solo habla con Google con GEMINI_API_KEY_VOZ.
const WS = globalThis.WebSocket || require("module").createRequire("/app/package.json")("ws");
const KEY = process.env.GEMINI_API_KEY_VOZ;
const URL_VOZ = "wss://generativelanguage.googleapis.com/ws/google.ai.generativelanguage.v1beta.GenerativeService.BidiGenerateContentConstrained";
const setup = { model: "models/gemini-live-1", generationConfig: { responseModalities: ["AUDIO"], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: "Puck" } } }, thinkingConfig: { thinkingLevel: "minimal" } }, systemInstruction: { parts: [{ text: "Eres Guzzi. Saluda en español en una frase corta." }] }, outputAudioTranscription: {} };
(async () => {
  if (!KEY) return console.log("sin GEMINI_API_KEY_VOZ");
  const ahora = Date.now();
  const r = await fetch("https://generativelanguage.googleapis.com/v1beta/auth_tokens", { method: "POST", headers: { "x-goog-api-key": KEY, "Content-Type": "application/json" }, body: JSON.stringify({ uses: 1, expireTime: new Date(ahora + 120000).toISOString(), newSessionExpireTime: new Date(ahora + 60000).toISOString(), bidiGenerateContentSetup: setup }) });
  const j = await r.json().catch(() => ({}));
  console.log("pase HTTP", r.status, j.name ? "ok" : String(j.error?.message || "").slice(0, 160));
  if (!j.name) return;
  const t0 = Date.now(); let audio = 0, texto = "", primera = 0;
  const res = await new Promise((ok) => {
    const ws = new WS(`${URL_VOZ}?access_token=${encodeURIComponent(j.name)}`);
    const fin = setTimeout(() => { ws.close(); ok("sin respuesta completa en 20 s"); }, 20000);
    ws.onopen = () => ws.send(JSON.stringify({ setup }));
    ws.onmessage = (ev) => {
      const m = JSON.parse(typeof ev.data === "string" ? ev.data : Buffer.from(ev.data).toString());
      if (m.setupComplete) ws.send(JSON.stringify({ clientContent: { turns: [{ role: "user", parts: [{ text: "Hola" }] }], turnComplete: true } }));
      for (const p of m.serverContent?.modelTurn?.parts || []) if (p.inlineData?.data) { audio += p.inlineData.data.length; if (!primera) primera = Date.now() - t0; }
      if (m.serverContent?.outputTranscription?.text) texto += m.serverContent.outputTranscription.text;
      if (m.serverContent?.turnComplete) { clearTimeout(fin); ws.close(); ok("turno completo"); }
    };
    ws.onclose = (e) => { clearTimeout(fin); ok(`cerrado ${e.code} ${String(e.reason).slice(0, 140)}`); };
  });
  console.log("Gemini Live:", res, "| primera voz", primera, "ms | audio", Math.round(audio * 0.75 / 48000 * 10) / 10, "s | dice:", texto.slice(0, 120));
})().catch((e) => console.log("error:", e.message));
