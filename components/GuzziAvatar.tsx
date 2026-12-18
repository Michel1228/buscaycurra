"use client";

/**
 * components/GuzziAvatar.tsx — Guzzi, el de HUBI, en vídeo.
 *
 * 18 dic 2026, Michel: fuera la cabeza sacada de Blender. Guzzi es el del pack
 * de HUBI: cinco vídeos de 5 s en public/guzzi (idle, working, making,
 * celebrating, waking; la versión de fondo negro) y guzzi.webp de póster.
 * Al tocarlo saluda con la voz del propio móvil (es-ES, 0 €) y, mientras
 * habla, sale «working».
 *
 * - El negro del vídeo se funde con los fondos oscuros de la app
 *   (mix-blend-mode: lighten, en globals.css). Si un navegador no lo aplica,
 *   queda una caja negra con las esquinas redondeadas.
 * - Por debajo de 36 px (burbujas del chat, menú) va la imagen fija: un vídeo
 *   por mensaje es demasiado para un icono de 28 px.
 * - Con «reducir movimiento» activado no se mueve: se queda quieto.
 * - Con `tareas`, va de una a otra: cada vídeo una vez y entra el siguiente
 *   con un fundido (18 dic, Michel: «que haga movimientos haciendo tareas»).
 *   Sin póster: si no, entre tarea y tarea asomaba la imagen fija.
 */

import Image from "next/image";
import { useEffect, useRef, useState } from "react";

export type EstadoGuzzi = "idle" | "working" | "making" | "celebrating" | "waking" | "speaking";

const VIDEOS: Record<EstadoGuzzi, string> = {
  idle: "/guzzi/idle.mp4",
  working: "/guzzi/working.mp4",
  making: "/guzzi/making.mp4",
  celebrating: "/guzzi/celebrating.mp4",
  waking: "/guzzi/waking.mp4",
  speaking: "/guzzi/working.mp4",
};
const POSTER = "/guzzi/guzzi.webp";
const SALUDO = "¡Hola! Soy Guzzi, tu asistente de Busca y Curra. ¿Buscamos trabajo?";

interface Props {
  estado?: EstadoGuzzi;
  size?: number;
  /** Suena otra voz de Guzzi (frase grabada o voz en directo). */
  hablando?: boolean;
  /** Al tocarlo saluda. Apagado donde ya suena otra voz o va dentro de un enlace o botón. */
  habla?: boolean;
  /** Las va haciendo una tras otra mientras no habla. */
  tareas?: EstadoGuzzi[];
  className?: string;
}

export default function GuzziAvatar({ estado = "idle", size = 120, hablando = false, habla = true, tareas, className = "" }: Props) {
  const ref = useRef<HTMLVideoElement>(null);
  const [saludando, setSaludando] = useState(false);
  const [paso, setPaso] = useState(0);
  const ronda = hablando || saludando ? [] : tareas ?? [];
  const enTareas = ronda.length > 0;
  const src = VIDEOS[hablando || saludando ? "speaking" : enTareas ? ronda[paso % ronda.length] : estado];

  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) { v.pause(); return; }
    v.play().catch(() => {});
  }, [src]);

  const saludar = () => {
    if (!("speechSynthesis" in window)) return;
    const u = new SpeechSynthesisUtterance(SALUDO);
    u.lang = "es-ES";
    u.onstart = () => setSaludando(true);
    u.onend = () => setSaludando(false);
    u.onerror = () => setSaludando(false);
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  };

  return (
    <span className={`guzzi-avatar ${className}`} style={{ width: size, height: size }}
      role="img" aria-label="Guzzi" onClick={habla ? saludar : undefined}>
      {size < 36 ? (
        <Image src={POSTER} alt="" width={size} height={size} draggable={false} />
      ) : (
        <video key={src} ref={ref} src={src} poster={enTareas ? undefined : POSTER} autoPlay loop={!enTareas} muted playsInline preload="auto" aria-hidden="true"
          onEnded={enTareas ? () => setPaso((p) => p + 1) : undefined} />
      )}
    </span>
  );
}
