/**
 * lib/guzzi/voz-cabeza.ts — Las frases grabadas de Guzzi.
 *
 * Las frases están grabadas UNA vez con la voz de la entrevista (Gemini TTS,
 * scripts/grabar-voz-entrevista.mjs) en public/voz/guzzi/<id>.mp3, y el texto
 * exacto en lib/guzzi/voz-grabada.json. Oírlas no cuesta nada: es un mp3.
 *
 * Un solo elemento de audio para todo, como en lib/entrevistas/voz.ts: el
 * iPhone solo deja sonar audio que empieza con un toque, y un elemento ya
 * desbloqueado puede volver a sonar luego.
 *
 * Hasta el 18 dic 2026 medía el volumen para mover la boca de la cabeza de
 * Blender. El Guzzi de HUBI es un vídeo (components/GuzziAvatar) y no lo usa.
 */

import textos from "./voz-grabada.json";

export type FraseGuzzi = keyof typeof textos;

export function textoDe(id: FraseGuzzi): string {
  return textos[id];
}

let audio: HTMLAudioElement | null = null;

function preparar(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
  }
  return audio;
}

interface Eventos {
  alAcabar?: () => void;
  /** El navegador no dejó sonar: hay que pedir un toque y llamar a `reintentar`. */
  alBloquear?: (reintentar: () => void) => void;
}

/** Dice una frase grabada. Llamar desde un toque (onClick) la primera vez. */
export function decir(id: FraseGuzzi, eventos: Eventos = {}) {
  parar();
  const a = preparar();
  const acabar = () => {
    a.onended = null;
    a.onerror = null;
    eventos.alAcabar?.();
  };
  a.onended = acabar;
  a.onerror = acabar;
  a.src = `/voz/guzzi/${id}.mp3`;
  a.play().catch((e: unknown) => {
    const nombre = (e as Error)?.name;
    if (nombre === "AbortError") return;
    if (nombre === "NotAllowedError" && eventos.alBloquear) {
      eventos.alBloquear(() => decir(id, eventos));
      return;
    }
    eventos.alAcabar?.();
  });
}

export function parar() {
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
  }
}
