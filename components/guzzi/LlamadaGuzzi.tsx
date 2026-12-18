"use client";

/**
 * components/guzzi/LlamadaGuzzi.tsx — Llamar a Guzzi y hablar con él en tiempo real (18 dic 2026).
 *
 * Michel: «¿cómo hablas en tiempo real con él? … como tienen los otros, un
 * teléfono descolgado, un silenciador». Un botón de llamar en el chat abre la
 * pantalla de llamada: Guzzi en grande (teclea mientras habla), lo que dice
 * escrito, el tiempo, y dos botones: silenciar el micrófono y colgar.
 *
 * - El pase y los minutos los da /api/gusi/llamada (lib/guzzi/llamada.ts).
 * - La voz va directa a Gemini Live (lib/guzzi/voz-en-directo).
 * - Al colgar, lo hablado y las ofertas que buscó se quedan en el chat.
 * - El gratis no tiene minutos: al pulsar le salen las ventajas de Esencial.
 */

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, PhoneOff } from "lucide-react";
import GuzziAvatar from "@/components/GuzziAvatar";
import { usarVozEnDirecto, type TurnoVoz } from "@/lib/guzzi/voz-en-directo";
import { buscarOfertas, MINUTOS_LLAMADA, type OfertaLlamada } from "@/lib/guzzi/llamada";

export interface FinLlamada { turnos: TurnoVoz[]; segundos: number; ofertas: OfertaLlamada[] }

interface InfoLlamada { activo: boolean; minutos: number; plan: string }

const NO_AHORA = "Ahora no se puede llamar a Guzzi. Prueba en un rato o escríbele.";

export const reloj = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function usarLlamadaGuzzi({ alAcabar, alNoPoder }: {
  /** Al colgar: lo hablado y las ofertas, para dejarlo en el chat. */
  alAcabar: (fin: FinLlamada) => void;
  /** No se puede llamar: el texto para el chat y, si es el plan gratis, «llamada» para las ventajas. */
  alNoPoder: (texto: string, ventajas?: "llamada") => void;
}) {
  const [info, setInfo] = useState<InfoLlamada>({ activo: false, minutos: 0, plan: "free" });
  const reserva = useRef<string | null>(null);
  const colgado = useRef(false);
  const ofertas = useRef<OfertaLlamada[]>([]);

  const cargar = () => fetch("/api/gusi/llamada").then((r) => r.json())
    .then((d: Partial<InfoLlamada>) => setInfo({ activo: !!d.activo, minutos: d.minutos ?? 0, plan: d.plan ?? "free" }))
    .catch(() => {});
  useEffect(() => { cargar(); }, []);

  const avisarColgado = (id: string) => {
    fetch("/api/gusi/llamada", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ accion: "colgar", id }), keepalive: true,
    }).catch(() => {}).finally(cargar);
  };

  const voz = usarVozEnDirecto({
    pedirPase: async () => {
      const res = await fetch("/api/gusi/llamada", {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ accion: "empezar" }),
      });
      const d = await res.json().catch(() => ({})) as { id?: string; pase?: string; url?: string; setup?: unknown; segundos?: number; error?: string };
      if (!res.ok || !d.id || !d.pase || !d.url) throw new Error(d.error || NO_AHORA);
      // Si colgó mientras conectaba, se devuelven los minutos ya.
      if (colgado.current) avisarColgado(d.id);
      else reserva.current = d.id;
      return { pase: d.pase, url: d.url, setup: d.setup, segundos: d.segundos ?? 60 };
    },
    herramienta: async (fc) => {
      if (fc.name !== "buscar_ofertas") return { error: "Esa herramienta no existe." };
      const hecho = await buscarOfertas(fc.args);
      for (const o of hecho.ofertas) if (!ofertas.current.some((x) => x.id === o.id)) ofertas.current.push(o);
      return hecho.respuesta;
    },
    textos: {
      tiempo: "Se ha acabado el tiempo de esta llamada. Puedes volver a llamar si te quedan minutos, o escribirme.",
      cortado: "Se ha cortado la llamada. Si quieres, vuelve a llamar o escríbeme.",
      fallo: NO_AHORA,
      seAcaba: "La llamada se acaba en un momento.",
    },
    alAcabar: (turnos, segundos) => {
      colgado.current = true;
      if (reserva.current) { avisarColgado(reserva.current); reserva.current = null; }
      alAcabar({ turnos, segundos, ofertas: ofertas.current });
      ofertas.current = [];
    },
  });

  function llamar() {
    if (info.minutos <= 0) {
      if (info.plan === "free") alNoPoder(`Llamar a Guzzi es del plan Esencial: hablas con él en directo, ${MINUTOS_LLAMADA.esencial} minutos al mes.`, "llamada");
      else alNoPoder("Ya has hablado tus minutos de llamada de este mes. El día 1 se recargan; mientras, escríbeme.");
      return;
    }
    colgado.current = false;
    voz.empezar();
  }

  return { ...voz, info, llamar };
}

type Llamada = ReturnType<typeof usarLlamadaGuzzi>;

export function PantallaLlamada({ llamada }: { llamada: Llamada }) {
  const { estado, subtitulo, aviso, silenciado, segundos, colgar, silenciar } = llamada;
  if (estado === "parado") return null;
  const linea = estado === "conectando" ? "Llamando a Guzzi…"
    : silenciado ? "Micrófono silenciado: Guzzi no te oye"
    : estado === "hablando" ? "Guzzi está hablando" : "Te escucho";

  return (
    <div role="dialog" aria-modal="true" aria-label="Llamada con Guzzi"
      className="fixed inset-0 z-[10000] flex flex-col items-center justify-between px-6 pt-[max(2.5rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]"
      style={{ background: "radial-gradient(90% 60% at 50% 30%, rgba(163,230,53,0.14), transparent 70%), #0b0e14" }}>
      <div className="text-center space-y-1">
        <p className="text-lg font-bold" style={{ color: "#f1f5f9" }}>Guzzi</p>
        <p className="text-sm" style={{ color: silenciado ? "#fcd34d" : "#94a3b8" }} aria-live="polite">{linea}</p>
        {estado !== "conectando" && <p className="text-sm tabular-nums" style={{ color: "#64748b" }}>{reloj(segundos)}</p>}
      </div>

      <div className="flex flex-col items-center gap-5 w-full max-w-md">
        <GuzziAvatar size={220} habla={false} estado={estado === "conectando" ? "waking" : "idle"} hablando={estado === "hablando"} />
        <p className="text-center text-[15px] leading-relaxed min-h-[4.5rem]" style={{ color: "#e2e8f0" }} aria-live="polite">
          {estado === "conectando" ? "" : subtitulo}
        </p>
        {aviso && <p role="alert" className="text-xs text-center" style={{ color: "#fcd34d" }}>{aviso}</p>}
      </div>

      <div className="w-full max-w-md space-y-4">
        <div className="flex items-start justify-center gap-14">
          <button type="button" onClick={() => silenciar(!silenciado)} disabled={estado === "conectando"}
            aria-pressed={silenciado} className="flex flex-col items-center gap-2 disabled:opacity-50">
            <span className="w-16 h-16 rounded-full flex items-center justify-center"
              style={silenciado ? { background: "#f1f5f9", color: "#0b0e14" } : { background: "#1e212b", color: "#f1f5f9", border: "1px solid #2d3142" }}>
              {silenciado ? <MicOff size={26} aria-hidden="true" /> : <Mic size={26} aria-hidden="true" />}
            </span>
            <span className="text-xs" style={{ color: "#cbd5e1" }}>{silenciado ? "Activar micro" : "Silenciar"}</span>
          </button>
          <button type="button" onClick={colgar} className="flex flex-col items-center gap-2">
            <span className="w-16 h-16 rounded-full flex items-center justify-center" style={{ background: "#ef4444", color: "white" }}>
              <PhoneOff size={26} aria-hidden="true" />
            </span>
            <span className="text-xs" style={{ color: "#cbd5e1" }}>Colgar</span>
          </button>
        </div>
        <p className="text-[11px] text-center" style={{ color: "#64748b" }}>
          Hablas con Guzzi, un asistente con IA. No se guarda el audio. Lo que habléis y las ofertas se quedan en el chat al colgar.
        </p>
      </div>
    </div>
  );
}
