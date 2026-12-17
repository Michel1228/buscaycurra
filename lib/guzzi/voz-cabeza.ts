/**
 * lib/guzzi/voz-cabeza.ts — Las frases grabadas de Guzzi, con la boca moviéndose.
 *
 * Las frases están grabadas UNA vez con la voz de la entrevista (Gemini TTS,
 * scripts/grabar-voz-entrevista.mjs) en public/voz/guzzi/<id>.mp3, y el texto
 * exacto en lib/guzzi/voz-grabada.json. Oírlas no cuesta nada: es un mp3.
 *
 * El volumen se mide con Web Audio (un AnalyserNode) y se deja en `nivel`, que
 * es lo que lee components/guzzi/GuzziCabeza para abrir la boca. Un solo
 * elemento de audio para todo, como en lib/entrevistas/voz.ts: el iPhone solo
 * deja sonar audio que empieza con un toque, y un elemento ya desbloqueado
 * puede volver a sonar luego. Si Web Audio no está, o está pero no mide nada,
 * suena igual y la boca se mueve sola mientras dura.
 */

import type { NivelVoz } from "@/components/guzzi/GuzziCabeza";
import textos from "./voz-grabada.json";

export type FraseGuzzi = keyof typeof textos;

export function textoDe(id: FraseGuzzi): string {
  return textos[id];
}

let audio: HTMLAudioElement | null = null;
let ctx: AudioContext | null = null;
let analizador: AnalyserNode | null = null;
let raf = 0;
let nivelActivo: NivelVoz | null = null;
// Algunos navegadores dejan sonar el audio pero el AnalyserNode solo da
// silencio (contexto sin salida, algunos WebView). Si en el primer trozo de
// la frase no ha medido nada, la boca se mueve sola el resto de esa frase.
let algoMedido = false;
let medidorMudo = false;

function preparar(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
  }
  if (!ctx) {
    try {
      const AC = window.AudioContext
        || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (AC) {
        ctx = new AC();
        const fuente = ctx.createMediaElementSource(audio);
        analizador = ctx.createAnalyser();
        analizador.fftSize = 1024;
        fuente.connect(analizador);
        analizador.connect(ctx.destination);
      }
    } catch {
      ctx = null;
      analizador = null;
    }
  }
  return audio;
}

function medir() {
  const n = nivelActivo;
  if (!n || !audio) return;
  if (analizador && !medidorMudo) {
    const buf = new Uint8Array(analizador.fftSize);
    analizador.getByteTimeDomainData(buf);
    let suma = 0;
    for (let i = 0; i < buf.length; i++) {
      const d = (buf[i] - 128) / 128;
      suma += d * d;
    }
    const rms = Math.sqrt(suma / buf.length);
    if (rms > 0.003) algoMedido = true;
    else if (!algoMedido && audio.currentTime > 0.8) medidorMudo = true;
    n.current = Math.min(1, Math.max(0, (rms - 0.015) * 5));
  } else {
    const t = performance.now();
    n.current = audio.paused ? 0 : 0.33 + 0.28 * Math.sin(t / 70) * Math.sin(t / 190);
  }
  raf = requestAnimationFrame(medir);
}

function quieto() {
  cancelAnimationFrame(raf);
  if (nivelActivo) nivelActivo.current = 0;
}

interface Eventos {
  alAcabar?: () => void;
  /** El navegador no dejó sonar: hay que pedir un toque y llamar a `reintentar`. */
  alBloquear?: (reintentar: () => void) => void;
}

/** Dice una frase grabada. Llamar desde un toque (onClick) la primera vez. */
export function decir(id: FraseGuzzi, nivel: NivelVoz, eventos: Eventos = {}) {
  parar();
  const a = preparar();
  ctx?.resume().catch(() => { /* sigue sin Web Audio */ });
  nivelActivo = nivel;
  algoMedido = false;
  medidorMudo = false;
  const acabar = () => {
    quieto();
    a.onended = null;
    a.onerror = null;
    eventos.alAcabar?.();
  };
  a.onended = acabar;
  a.onerror = acabar;
  a.src = `/voz/guzzi/${id}.mp3`;
  a.play()
    .then(() => { raf = requestAnimationFrame(medir); })
    .catch((e: unknown) => {
      const nombre = (e as Error)?.name;
      if (nombre === "AbortError") return;
      quieto();
      if (nombre === "NotAllowedError" && eventos.alBloquear) {
        eventos.alBloquear(() => decir(id, nivel, eventos));
        return;
      }
      eventos.alAcabar?.();
    });
}

export function parar() {
  quieto();
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
  }
}
