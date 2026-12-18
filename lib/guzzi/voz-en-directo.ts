"use client";

/**
 * lib/guzzi/voz-en-directo.ts — Hablar con Guzzi en tiempo real, en el navegador.
 *
 * Lo usan la voz de empresas (components/empresas/GuzziVoz, 17 dic 2026) y la
 * llamada de candidatos (components/guzzi/LlamadaGuzzi, 18 dic 2026).
 *
 * - Nuestro servidor da un pase de un uso con todo fijado (modelo,
 *   instrucciones, herramientas) y el navegador habla con Gemini Live directo:
 *   la voz no pasa por nuestro servidor ni se guarda.
 * - Micrófono a 16 kHz (public/guzzi/microfono-worklet.js); la voz de Guzzi
 *   llega a 24 kHz y suena aquí. Si se le interrumpe, se calla.
 * - Silenciar: el micrófono deja de mandar audio y el modelo sabe que se ha
 *   cortado (audioStreamEnd), así no se queda esperando a que acabes.
 * - `empezar` hay que llamarlo dentro del toque: el iPhone solo deja sonar
 *   audio de un contexto creado en un toque.
 */

import { useEffect, useRef, useState } from "react";

export type EstadoVoz = "parado" | "conectando" | "escuchando" | "hablando";

export interface PaseVoz {
  pase: string;
  url: string;
  /** La configuración del pase: el navegador la repite al conectar. */
  setup: unknown;
  /** Lo que puede durar esta conversación. */
  segundos: number;
}

export interface PeticionHerramienta { id: string; name: string; args: unknown }

export interface TurnoVoz { quien: "tu" | "guzzi"; texto: string }

export interface TextosVoz {
  /** Se acabó el tiempo del pase. */
  tiempo: string;
  /** Se cortó la conexión. */
  cortado: string;
  /** No se pudo conectar. */
  fallo: string;
  /** El modelo avisa de que va a cerrar. */
  seAcaba: string;
}

interface Opciones {
  /** Pide el pase a nuestro servidor. Si no se puede, lanza un Error con el texto para la persona. */
  pedirPase: () => Promise<PaseVoz>;
  /** Hace lo que pide el modelo y devuelve lo que se le contesta. */
  herramienta: (h: PeticionHerramienta) => Promise<Record<string, unknown>> | Record<string, unknown>;
  textos: TextosVoz;
  /** Al acabar por lo que sea (colgar, corte, tiempo): lo hablado y cuánto duró. */
  alAcabar?: (turnos: TurnoVoz[], segundos: number) => void;
}

function aBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

interface Recursos {
  ws?: WebSocket; ctx?: AudioContext; mic?: MediaStream; suenan: Set<AudioBufferSourceNode>;
  siguiente: number; fin?: ReturnType<typeof setTimeout>; reloj?: ReturnType<typeof setInterval>;
  parando: boolean; silenciado: boolean; inicio: number; turnos: TurnoVoz[];
}
const nuevos = (): Recursos => ({ suenan: new Set(), siguiente: 0, parando: false, silenciado: false, inicio: 0, turnos: [] });

export function usarVozEnDirecto({ pedirPase, herramienta, textos, alAcabar }: Opciones) {
  const [estado, setEstado] = useState<EstadoVoz>("parado");
  const [subtitulo, setSubtitulo] = useState("");
  const [aviso, setAviso] = useState("");
  const [silenciado, setSilenciado] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const recursos = useRef<Recursos>(nuevos());
  // Las funciones de quien lo usa cambian en cada pintado: se leen al momento.
  const opciones = useRef({ pedirPase, herramienta, textos, alAcabar });
  opciones.current = { pedirPase, herramienta, textos, alAcabar };

  useEffect(() => () => parar(), []); // eslint-disable-line react-hooks/exhaustive-deps

  function callarGuzzi() {
    const r = recursos.current;
    r.suenan.forEach((s) => { try { s.stop(); } catch { /* ya parado */ } });
    r.suenan.clear();
    r.siguiente = 0;
  }

  function apuntar(quien: TurnoVoz["quien"], texto: string) {
    const t = recursos.current.turnos;
    const ultimo = t[t.length - 1];
    if (ultimo?.quien === quien) ultimo.texto += texto;
    else t.push({ quien, texto });
  }

  function parar(motivo = "") {
    const r = recursos.current;
    if (r.parando) return;
    r.parando = true;
    callarGuzzi();
    if (r.fin) clearTimeout(r.fin);
    if (r.reloj) clearInterval(r.reloj);
    try { r.ws?.close(); } catch { /* ya cerrado */ }
    r.mic?.getTracks().forEach((t) => t.stop());
    r.ctx?.close().catch(() => {});
    const duro = r.inicio ? Math.round((Date.now() - r.inicio) / 1000) : 0;
    const turnos = r.turnos.map((t) => ({ ...t, texto: t.texto.trim() })).filter((t) => t.texto);
    recursos.current = nuevos();
    setEstado("parado");
    setSilenciado(false);
    if (motivo) setAviso(motivo);
    if (r.ws || r.mic) opciones.current.alAcabar?.(turnos, duro);
  }

  function silenciar(si: boolean) {
    const r = recursos.current;
    r.silenciado = si;
    r.mic?.getAudioTracks().forEach((t) => { t.enabled = !si; });
    if (si && r.ws?.readyState === WebSocket.OPEN) r.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    setSilenciado(si);
  }

  async function empezar() {
    if (estado !== "parado") return;
    setAviso("");
    setSubtitulo("");
    setSegundos(0);
    setEstado("conectando");
    const r = recursos.current;
    try {
      // El audio tiene que arrancar dentro del toque (iPhone): primero el contexto.
      const ctx = new AudioContext();
      r.ctx = ctx;
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      r.mic = mic;
      if (r.parando) { mic.getTracks().forEach((t) => t.stop()); return; }
      const d = await opciones.current.pedirPase();
      if (r.parando) return;

      await ctx.audioWorklet.addModule("/guzzi/microfono-worklet.js");
      const micro = new AudioWorkletNode(ctx, "guzzi-microfono");
      const mudo = ctx.createGain();
      mudo.gain.value = 0;
      ctx.createMediaStreamSource(mic).connect(micro).connect(mudo).connect(ctx.destination);

      const ws = new WebSocket(`${d.url}?access_token=${encodeURIComponent(d.pase)}`);
      r.ws = ws;
      const enviar = (m: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
      ws.onopen = () => enviar({ setup: d.setup });
      const cortado = (texto: string) => { if (recursos.current === r && !r.parando) parar(texto); };
      ws.onerror = () => cortado(opciones.current.textos.fallo);
      ws.onclose = () => cortado(opciones.current.textos.cortado);
      ws.onmessage = async (ev) => {
        const m = JSON.parse(typeof ev.data === "string" ? ev.data : await (ev.data as Blob).text());
        if (m.setupComplete) {
          micro.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
            if (!r.silenciado) enviar({ realtimeInput: { audio: { data: aBase64(e.data), mimeType: "audio/pcm;rate=16000" } } });
          };
          enviar({ clientContent: { turns: [{ role: "user", parts: [{ text: "Hola" }] }], turnComplete: true } });
          setEstado("escuchando");
          r.inicio = Date.now();
          r.reloj = setInterval(() => setSegundos(Math.round((Date.now() - r.inicio) / 1000)), 1000);
          r.fin = setTimeout(() => parar(opciones.current.textos.tiempo), d.segundos * 1000);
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
            s.connect(ctx.destination);
            const cuando = Math.max(r.siguiente, ctx.currentTime + 0.05);
            s.start(cuando);
            r.siguiente = cuando + audio.duration;
            r.suenan.add(s);
            setEstado("hablando");
            s.onended = () => { r.suenan.delete(s); if (r.suenan.size === 0 && !r.parando) setEstado("escuchando"); };
          }
          if (sc.inputTranscription?.text) apuntar("tu", sc.inputTranscription.text);
          if (sc.outputTranscription?.text) {
            const nuevoTurno = r.turnos[r.turnos.length - 1]?.quien !== "guzzi";
            apuntar("guzzi", sc.outputTranscription.text);
            const t = sc.outputTranscription.text as string;
            setSubtitulo((antes) => (nuevoTurno ? t : antes + t).slice(-400));
          }
        }
        if (m.toolCall) {
          const functionResponses = await Promise.all((m.toolCall.functionCalls || []).map(async (fc: PeticionHerramienta) => {
            try {
              return { id: fc.id, name: fc.name, response: await opciones.current.herramienta(fc) };
            } catch {
              return { id: fc.id, name: fc.name, response: { error: "No ha salido bien. Dilo y sigue." } };
            }
          }));
          enviar({ toolResponse: { functionResponses } });
        }
        if (m.goAway) setAviso(opciones.current.textos.seAcaba);
      };
    } catch (e) {
      const err = e as Error;
      parar(err.name === "NotAllowedError"
        ? "Para hablar con Guzzi hay que dejar usar el micrófono. También puedes escribírselo."
        : err.message || opciones.current.textos.fallo);
    }
  }

  return { estado, subtitulo, aviso, silenciado, segundos, empezar, colgar: () => parar(), silenciar };
}
