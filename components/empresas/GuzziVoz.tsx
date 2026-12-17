"use client";

/**
 * Hablar con Guzzi de viva voz para redactar la oferta (Guzzi Empresas, fase 0, 17 dic 2026).
 * Va dentro de «Cuéntaselo a Guzzi» (components/empresas/GuzziOferta) y comparte su ficha.
 *
 * - Nuestro servidor da un pase de un uso (/api/empresas/voz/sesion) y el
 *   navegador habla con Gemini Live directo: la voz no pasa por nuestro
 *   servidor ni se guarda.
 * - Micrófono a 16 kHz (public/guzzi/microfono-worklet.js); la voz de Guzzi
 *   llega a 24 kHz y suena aquí, y su volumen mueve la boca de la cabeza.
 * - Cuando el modelo pide redactar_oferta, la ficha se cambia aquí con la misma
 *   lógica que por escrito (lib/empresas/voz.ts → borrador-oferta.ts).
 * - No publica ni manda nada: la oferta sale cuando la empresa pulsa el botón.
 */
import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import GuzziCabeza, { type NivelVoz } from "@/components/guzzi/GuzziCabeza";
import { configuracionVoz, usarRedactar, MINUTOS_SESION } from "@/lib/empresas/voz";
import type { BorradorOferta } from "@/lib/empresas/borrador-oferta";

type Estado = "parado" | "conectando" | "escuchando" | "hablando";

function aBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

export default function GuzziVoz({ borrador, alCambiar }: {
  borrador: BorradorOferta;
  alCambiar: (b: BorradorOferta, preguntas: string[]) => void;
}) {
  const [activo, setActivo] = useState(false);
  const [estado, setEstado] = useState<Estado>("parado");
  const [subtitulo, setSubtitulo] = useState("");
  const [aviso, setAviso] = useState("");
  const nivel = useRef<NivelVoz>({ current: 0 });
  const borradorRef = useRef(borrador);
  borradorRef.current = borrador;
  const recursos = useRef<{
    ws?: WebSocket; ctx?: AudioContext; mic?: MediaStream; suenan: Set<AudioBufferSourceNode>;
    siguiente: number; raf: number; fin?: ReturnType<typeof setTimeout>; nuevoTurno: boolean; parando: boolean;
  }>({ suenan: new Set(), siguiente: 0, raf: 0, nuevoTurno: true, parando: false });

  useEffect(() => {
    fetch("/api/empresas/voz/sesion").then((r) => r.json()).then((d: { activo?: boolean }) => setActivo(!!d.activo)).catch(() => {});
    return () => parar();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function callarGuzzi() {
    const r = recursos.current;
    r.suenan.forEach((s) => { try { s.stop(); } catch { /* ya parado */ } });
    r.suenan.clear();
    r.siguiente = 0;
  }

  function parar(motivo = "") {
    const r = recursos.current;
    r.parando = true;
    callarGuzzi();
    cancelAnimationFrame(r.raf);
    if (r.fin) clearTimeout(r.fin);
    try { r.ws?.close(); } catch { /* ya cerrado */ }
    r.mic?.getTracks().forEach((t) => t.stop());
    r.ctx?.close().catch(() => {});
    recursos.current = { suenan: new Set(), siguiente: 0, raf: 0, nuevoTurno: true, parando: false };
    nivel.current.current = 0;
    setEstado("parado");
    if (motivo) setAviso(motivo);
  }

  async function empezar() {
    setAviso("");
    setSubtitulo("");
    setEstado("conectando");
    const r = recursos.current;
    try {
      // El audio tiene que arrancar dentro del toque (iPhone): primero el contexto.
      const ctx = new AudioContext();
      r.ctx = ctx;
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      r.mic = mic;
      const res = await fetch("/api/empresas/voz/sesion", { method: "POST" });
      const d = await res.json().catch(() => ({})) as { pase?: string; url?: string; error?: string };
      if (!res.ok || !d.pase || !d.url) throw new Error(d.error || "Guzzi no puede hablar ahora. Prueba otra vez o escríbeselo.");

      await ctx.audioWorklet.addModule("/guzzi/microfono-worklet.js");
      const micro = new AudioWorkletNode(ctx, "guzzi-microfono");
      const mudo = ctx.createGain();
      mudo.gain.value = 0;
      ctx.createMediaStreamSource(mic).connect(micro).connect(mudo).connect(ctx.destination);
      const analizador = ctx.createAnalyser();
      analizador.fftSize = 1024;
      analizador.connect(ctx.destination);

      // La boca: volumen de lo que suena.
      const buf = new Uint8Array(analizador.fftSize);
      const medir = () => {
        analizador.getByteTimeDomainData(buf);
        let suma = 0;
        for (let i = 0; i < buf.length; i++) { const x = (buf[i] - 128) / 128; suma += x * x; }
        nivel.current.current = Math.min(1, Math.max(0, (Math.sqrt(suma / buf.length) - 0.015) * 5));
        r.raf = requestAnimationFrame(medir);
      };
      r.raf = requestAnimationFrame(medir);

      const ws = new WebSocket(`${d.url}?access_token=${encodeURIComponent(d.pase)}`);
      r.ws = ws;
      const enviar = (m: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
      ws.onopen = () => enviar({ setup: configuracionVoz() });
      const cortado = (texto: string) => { if (!recursos.current.parando && recursos.current.ws === ws) parar(texto); };
      ws.onerror = () => cortado("No se ha podido hablar con Guzzi. Prueba otra vez o escríbeselo.");
      ws.onclose = () => cortado("Se ha cortado la conversación. Lo que llevas sigue en la ficha.");
      ws.onmessage = async (ev) => {
        const m = JSON.parse(typeof ev.data === "string" ? ev.data : await (ev.data as Blob).text());
        if (m.setupComplete) {
          micro.port.onmessage = (e: MessageEvent<ArrayBuffer>) =>
            enviar({ realtimeInput: { audio: { data: aBase64(e.data), mimeType: "audio/pcm;rate=16000" } } });
          enviar({ clientContent: { turns: [{ role: "user", parts: [{ text: "Hola" }] }], turnComplete: true } });
          setEstado("escuchando");
          r.fin = setTimeout(() => parar(`Las conversaciones duran como mucho ${MINUTOS_SESION} minutos. La ficha sigue aquí: puedes volver a hablar.`), MINUTOS_SESION * 60_000);
        }
        const sc = m.serverContent;
        if (sc) {
          if (sc.interrupted) callarGuzzi();
          for (const p of sc.modelTurn?.parts || []) {
            const datos = p.inlineData?.data;
            if (!datos) continue;
            const bytes = Uint8Array.from(atob(datos), (c) => c.charCodeAt(0));
            const pcm = new Int16Array(bytes.buffer, 0, bytes.length >> 1);
            const audio = ctx.createBuffer(1, pcm.length, 24000);
            const canal = audio.getChannelData(0);
            for (let i = 0; i < pcm.length; i++) canal[i] = pcm[i] / 0x8000;
            const s = ctx.createBufferSource();
            s.buffer = audio;
            s.connect(analizador);
            const cuando = Math.max(r.siguiente, ctx.currentTime + 0.05);
            s.start(cuando);
            r.siguiente = cuando + audio.duration;
            r.suenan.add(s);
            setEstado("hablando");
            s.onended = () => { r.suenan.delete(s); if (r.suenan.size === 0 && !r.parando) setEstado("escuchando"); };
          }
          if (sc.inputTranscription?.text) r.nuevoTurno = true;
          if (sc.outputTranscription?.text) {
            const t = sc.outputTranscription.text as string;
            setSubtitulo((antes) => (r.nuevoTurno ? t : antes + t).slice(-400));
            r.nuevoTurno = false;
          }
        }
        if (m.toolCall) {
          const functionResponses = (m.toolCall.functionCalls || []).map((fc: { id: string; name: string; args: unknown }) => {
            if (fc.name !== "redactar_oferta") return { id: fc.id, name: fc.name, response: { error: "Esa herramienta no existe." } };
            const hecho = usarRedactar(borradorRef.current, fc.args);
            borradorRef.current = hecho.borrador;
            alCambiar(hecho.borrador, hecho.preguntas);
            return { id: fc.id, name: fc.name, response: hecho.respuesta };
          });
          enviar({ toolResponse: { functionResponses } });
        }
        if (m.goAway) setAviso("La conversación se acaba en un momento. La ficha se queda aquí.");
      };
    } catch (e) {
      const err = e as Error;
      parar(err.name === "NotAllowedError"
        ? "Para hablar con Guzzi hay que dejar usar el micrófono. También puedes escribírselo."
        : err.message || "Guzzi no puede hablar ahora. Prueba otra vez o escríbeselo.");
    }
  }

  if (!activo) return null;
  const enMarcha = estado !== "parado";

  return (
    <div className="rounded-xl p-3 space-y-2" style={{ background: "#0f1117", border: "1px solid #2d3142" }}>
      <div className="flex items-center gap-3">
        <GuzziCabeza size={84} nivel={nivel.current} escuchando={estado === "escuchando"} />
        <div className="flex-1 min-w-0 space-y-2">
          {enMarcha ? (
            <p className="text-sm leading-relaxed" style={{ color: "#e2e8f0" }} aria-live="polite">
              {estado === "conectando" ? "Conectando con Guzzi…" : subtitulo || (estado === "escuchando" ? "Te escucho…" : "…")}
            </p>
          ) : (
            <p className="text-xs" style={{ color: "#94a3b8" }}>
              O cuéntaselo de viva voz: Guzzi te pregunta lo que falte y va rellenando la oferta mientras habláis. Mejor con auriculares.
            </p>
          )}
          <button type="button" onClick={enMarcha ? () => parar() : empezar} disabled={estado === "conectando"}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-60"
            style={enMarcha
              ? { background: "#1e212b", color: "#cbd5e1", border: "1px solid #2d3142" }
              : { background: "linear-gradient(135deg, #22c55e, #5cb848)", color: "#1a1a12" }}>
            {enMarcha ? <><Square size={12} aria-hidden="true" />Terminar</> : <><Mic size={12} aria-hidden="true" />Hablar con Guzzi</>}
          </button>
        </div>
      </div>
      {aviso && <p role="alert" className="text-xs" style={{ color: "#fcd34d" }}>{aviso}</p>}
      <p className="text-[11px]" style={{ color: "#64748b" }}>
        Estás hablando con Guzzi, un asistente con IA. No se guarda el audio y no se manda nada hasta que pulses el botón de la oferta.
      </p>
    </div>
  );
}
