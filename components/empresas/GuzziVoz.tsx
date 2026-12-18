"use client";

/**
 * Hablar con Guzzi de viva voz para redactar la oferta (Guzzi Empresas, fase 0, 17 dic 2026).
 * Va dentro de «Cuéntaselo a Guzzi» (components/empresas/GuzziOferta) y comparte su ficha.
 *
 * - Nuestro servidor da un pase de un uso (/api/empresas/voz/sesion) y el
 *   navegador habla con Gemini Live directo (lib/guzzi/voz-en-directo, lo
 *   comparte con la llamada de candidatos): la voz no pasa por nuestro
 *   servidor ni se guarda.
 * - Cuando el modelo pide redactar_oferta, la ficha se cambia aquí con la misma
 *   lógica que por escrito (lib/empresas/voz.ts → borrador-oferta.ts).
 * - No publica ni manda nada: la oferta sale cuando la empresa pulsa el botón.
 */
import { useEffect, useRef, useState } from "react";
import { Mic, Square } from "lucide-react";
import GuzziAvatar from "@/components/GuzziAvatar";
import { configuracionVoz, usarRedactar, MINUTOS_SESION } from "@/lib/empresas/voz";
import { usarVozEnDirecto } from "@/lib/guzzi/voz-en-directo";
import type { BorradorOferta } from "@/lib/empresas/borrador-oferta";

export default function GuzziVoz({ borrador, alCambiar }: {
  borrador: BorradorOferta;
  alCambiar: (b: BorradorOferta, preguntas: string[]) => void;
}) {
  const [activo, setActivo] = useState(false);
  const borradorRef = useRef(borrador);
  borradorRef.current = borrador;

  useEffect(() => {
    fetch("/api/empresas/voz/sesion").then((r) => r.json()).then((d: { activo?: boolean }) => setActivo(!!d.activo)).catch(() => {});
  }, []);

  const { estado, subtitulo, aviso, empezar, colgar } = usarVozEnDirecto({
    pedirPase: async () => {
      const res = await fetch("/api/empresas/voz/sesion", { method: "POST" });
      const d = await res.json().catch(() => ({})) as { pase?: string; url?: string; error?: string };
      if (!res.ok || !d.pase || !d.url) throw new Error(d.error || "Guzzi no puede hablar ahora. Prueba otra vez o escríbeselo.");
      return { pase: d.pase, url: d.url, setup: configuracionVoz(), segundos: MINUTOS_SESION * 60 };
    },
    herramienta: (fc) => {
      if (fc.name !== "redactar_oferta") return { error: "Esa herramienta no existe." };
      const hecho = usarRedactar(borradorRef.current, fc.args);
      borradorRef.current = hecho.borrador;
      alCambiar(hecho.borrador, hecho.preguntas);
      return hecho.respuesta;
    },
    textos: {
      tiempo: `Las conversaciones duran como mucho ${MINUTOS_SESION} minutos. La ficha sigue aquí: puedes volver a hablar.`,
      cortado: "Se ha cortado la conversación. Lo que llevas sigue en la ficha.",
      fallo: "No se ha podido hablar con Guzzi. Prueba otra vez o escríbeselo.",
      seAcaba: "La conversación se acaba en un momento. La ficha se queda aquí.",
    },
  });

  if (!activo) return null;
  const enMarcha = estado !== "parado";

  return (
    <div className="rounded-xl p-3 space-y-2" style={{ background: "#0f1117", border: "1px solid #2d3142" }}>
      <div className="flex items-center gap-3">
        <GuzziAvatar size={84} estado={estado === "conectando" ? "waking" : "idle"} hablando={estado === "hablando"} habla={false} />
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
          <button type="button" onClick={enMarcha ? colgar : empezar} disabled={estado === "conectando"}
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
