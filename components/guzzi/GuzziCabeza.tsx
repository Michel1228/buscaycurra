"use client";

/**
 * components/guzzi/GuzziCabeza.tsx — La cabeza de Guzzi que flota y habla.
 *
 * POR QUÉ ASÍ (17 dic 2026, Michel). Quería a Guzzi «como en el vídeo»: la
 * cabeza flotando y hablando, para los candidatos y para las empresas. Las
 * caras de pago (HeyGen, D-ID…) cobran de 0,01 a 0,35 $ por minuto y no son
 * nuestra mascota. Esto son 5 fotogramas sacados en Blender del modelo de
 * Michel con el acabado del vídeo y de la ficha del personaje
 * (scripts/guzzi-avatar/guzzi_avatar_blender.py → public/guzzi/avatar): boca
 * cerrada, tres aperturas y un parpadeo. La boca sigue el volumen de la voz.
 * Cuesta 0 € por minuto y pesa unos 90 KB.
 *
 * El volumen llega por `nivel` (0..1, se lee en cada fotograma sin volver a
 * pintar React). Sin volumen y con `hablando`, la boca se mueve sola: sirve
 * para la voz del propio móvil, que no deja medir su sonido.
 */

import { useEffect, useRef } from "react";

export interface NivelVoz {
  current: number;
}

const FOTOS = ["cerrada", "a1", "a2", "a3", "parpadeo"] as const;
const PARPADEO = 4;
// Volumen a partir del cual se pasa a cada apertura de la boca.
const UMBRALES = [0.06, 0.2, 0.42];

interface Props {
  /** Lado en píxeles. */
  size?: number;
  /** Volumen de la voz que suena (0..1). */
  nivel?: NivelVoz | null;
  /** Habla sin volumen medible: la boca se mueve sola. */
  hablando?: boolean;
  /** Está escuchando: un aro que late. */
  escuchando?: boolean;
  className?: string;
  etiqueta?: string;
}

export default function GuzziCabeza({
  size = 160,
  nivel = null,
  hablando = false,
  escuchando = false,
  className = "",
  etiqueta = "Guzzi",
}: Props) {
  const fotos = useRef<(HTMLImageElement | null)[]>([]);
  const halo = useRef<HTMLDivElement>(null);
  const nivelRef = useRef(nivel);
  const hablandoRef = useRef(hablando);
  nivelRef.current = nivel;
  hablandoRef.current = hablando;

  useEffect(() => {
    let raf = 0;
    let visible = 0;
    let boca = 0;
    let cambio = 0;
    let env = 0;
    let parpadeoHasta = 0;
    let proximoParpadeo = performance.now() + 2200 + Math.random() * 2500;

    const mostrar = (i: number) => {
      if (i === visible) return;
      const nueva = fotos.current[i];
      const vieja = fotos.current[visible];
      if (nueva) nueva.style.opacity = "1";
      if (vieja) vieja.style.opacity = "0";
      visible = i;
    };

    const paso = (t: number) => {
      let v = nivelRef.current?.current ?? 0;
      if (!nivelRef.current && hablandoRef.current) {
        v = 0.33 + 0.28 * Math.sin(t / 70) * Math.sin(t / 190) + 0.14 * Math.sin(t / 37);
      }
      // Sube al momento y baja despacio: la boca no tiembla entre sílabas.
      env = Math.max(v, env * 0.82);
      const objetivo = env < UMBRALES[0] ? 0 : env < UMBRALES[1] ? 1 : env < UMBRALES[2] ? 2 : 3;
      // Como mucho unos 14 cambios por segundo: más rápido parece un fallo.
      if (objetivo !== boca && t - cambio > 70) {
        boca = objetivo;
        cambio = t;
      }
      // Parpadea solo con la boca cerrada (el fotograma lleva la boca cerrada).
      if (t > proximoParpadeo && boca === 0) {
        parpadeoHasta = t + 140;
        proximoParpadeo = t + 2600 + Math.random() * 3400;
      }
      mostrar(t < parpadeoHasta && boca === 0 ? PARPADEO : boca);
      if (halo.current) {
        halo.current.style.transform = `scale(${(1 + env * 0.14).toFixed(3)})`;
        halo.current.style.opacity = (0.5 + env * 0.5).toFixed(3);
      }
      raf = requestAnimationFrame(paso);
    };
    raf = requestAnimationFrame(paso);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <div className={`guzzi-cabeza ${className}`} style={{ width: size, height: size }} role="img" aria-label={etiqueta}>
      <div ref={halo} className="guzzi-cabeza-halo" aria-hidden="true" />
      {escuchando && <div className="guzzi-cabeza-escucha" aria-hidden="true" />}
      <div className="guzzi-cabeza-flota">
        {FOTOS.map((f, i) => (
          // eslint-disable-next-line @next/next/no-img-element -- fotogramas que se alternan sin parpadeo; next/image los recargaría
          <img
            key={f}
            ref={(el) => { fotos.current[i] = el; }}
            src={`/guzzi/avatar/${f}.webp`}
            alt=""
            draggable={false}
            decoding="async"
            style={{ opacity: i === 0 ? 1 : 0 }}
          />
        ))}
      </div>
    </div>
  );
}
