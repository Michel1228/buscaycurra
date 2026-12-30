"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Play, X } from "lucide-react";

/**
 * «Míralo en vídeo» dentro de la pantalla que enseña (30 dic 2026). Los tutoriales
 * solo estaban en /tutoriales y Michel no los encontró: ahora el de cada cosa se
 * abre encima, sin salir de donde estás.
 */
export default function BotonTutorial({ id, texto }: { id: string; texto: string }) {
  const [abierto, setAbierto] = useState(false);
  const boton = useRef<HTMLButtonElement>(null);
  const cerrar = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!abierto) return;
    const antes = document.body.style.overflow;
    const vuelve = boton.current;
    document.body.style.overflow = "hidden";
    cerrar.current?.focus();
    const tecla = (e: KeyboardEvent) => { if (e.key === "Escape") setAbierto(false); };
    window.addEventListener("keydown", tecla);
    return () => {
      document.body.style.overflow = antes;
      window.removeEventListener("keydown", tecla);
      vuelve?.focus();
    };
  }, [abierto]);

  return (
    <>
      <button ref={boton} type="button" onClick={() => setAbierto(true)}
        className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full text-xs font-bold transition hover:brightness-110"
        style={{ background: "rgba(163,230,53,0.1)", border: "1px solid rgba(163,230,53,0.4)", color: "#d9f99d" }}>
        <Play size={13} fill="currentColor" aria-hidden="true" /> {texto}
      </button>
      {abierto && createPortal(
        <div role="dialog" aria-modal="true" aria-label={texto} onClick={() => setAbierto(false)}
          className="fixed inset-0 z-[100] flex items-center justify-center p-4"
          style={{ background: "rgba(2,4,6,0.86)" }}>
          <div className="relative" onClick={(e) => e.stopPropagation()}>
            <video src={`/tutoriales/${id}.mp4`} poster={`/tutoriales/${id}.jpg`} controls autoPlay playsInline
              className="block rounded-2xl bg-black" style={{ height: "min(84vh, 860px)", maxWidth: "92vw", aspectRatio: "720 / 1758" }} />
            <button ref={cerrar} type="button" onClick={() => setAbierto(false)} aria-label="Cerrar el vídeo"
              className="absolute top-2 right-2 inline-flex items-center justify-center w-11 h-11 rounded-full"
              style={{ background: "rgba(10,13,19,0.85)", border: "1px solid rgba(148,163,184,0.35)", color: "#f1f5f9" }}>
              <X size={18} aria-hidden="true" />
            </button>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}
