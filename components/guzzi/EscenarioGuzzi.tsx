"use client";

/**
 * components/guzzi/EscenarioGuzzi.tsx — Guzzi flotando arriba del chat.
 *
 * 17 dic 2026, Michel: «cuando entran y quieren hablar con Guzzi, vamos a
 * poner esa cabeza flotando ahí», y a quien tiene un plan de pago «una
 * presentación que no nos cueste prácticamente nada, y que continúe».
 *
 * - Plan de pago: la presentación (35 s) de cómo trabajamos.
 * - Plan gratis: el saludo (12 s).
 * Las dos son frases grabadas una vez (lib/guzzi/voz-cabeza.ts): oírlas cuesta
 * 0 €. Al acabar, el escenario se pliega y la conversación sigue. Quien ya la
 * oyó una vez entra con el escenario plegado (se recuerda en el navegador).
 *
 * PLEGADO NO ES QUITADO (18 dic 2026, Michel: «quitaste los dos… devuelve el
 * que salía dentro del chat»). Plegado, Guzzi se queda en una franja pequeña
 * encima de la conversación y hace lo que está haciendo de verdad (`tarea`):
 * al entrar se despereza, espera quieto con su maletín, piensa con la bola de
 * cristal, escribe en el portátil y, cuando algo sale bien, lo celebra con la
 * capa. La franja se queda fija bajo la barra de arriba al bajar por el chat
 * (en /app/gusi se desplaza la ventana, no la caja de mensajes).
 */

import { useEffect, useState } from "react";
import { Phone, Volume2 } from "lucide-react";
import GuzziAvatar, { type EstadoGuzzi } from "@/components/GuzziAvatar";
import { decir, parar, textoDe, type FraseGuzzi } from "@/lib/guzzi/voz-cabeza";

const CLAVE = "guzzi-escenario";
// Mientras no habla, Guzzi va haciendo cosas: teclea, juega con burbujas, celebra con su capa y se despereza.
const TAREAS: EstadoGuzzi[] = ["working", "making", "celebrating", "waking"];

/** Lo que Guzzi está haciendo ahora en el chat, con su movimiento. */
export interface TareaGuzzi { estado: EstadoGuzzi; texto: string }

export function escenarioPlegadoGuardado(): boolean {
  try { return localStorage.getItem(CLAVE) === "plegado"; } catch { return false; }
}

export default function EscenarioGuzzi({ dePago, plegado, tarea, alPlegar, alAbrir, alLlamar }: {
  dePago: boolean;
  /** Franja pequeña: la conversación ya ha empezado. */
  plegado: boolean;
  /** Lo que está haciendo; sin nada, espera. */
  tarea: TareaGuzzi | null;
  alPlegar: () => void;
  alAbrir: () => void;
  /** Llamar a Guzzi y hablar con él en tiempo real (solo si está encendido). */
  alLlamar?: () => void;
}) {
  const frase: FraseGuzzi = dePago ? "presentacion" : "saludo";
  const [hablando, setHablando] = useState(false);
  const [pideToque, setPideToque] = useState<null | (() => void)>(null);
  // Al entrar se despereza una vez (el vídeo dura 5 s) y luego espera.
  const [despierto, setDespierto] = useState(false);

  useEffect(() => () => parar(), []);
  useEffect(() => {
    const t = setTimeout(() => setDespierto(true), 5000);
    return () => clearTimeout(t);
  }, []);
  // Si se pliega mientras suena la presentación (se ha escrito algo), se calla.
  useEffect(() => {
    if (plegado) { parar(); setHablando(false); setPideToque(null); }
  }, [plegado]);

  function plegar(recordar: boolean) {
    parar();
    setHablando(false);
    if (recordar) { try { localStorage.setItem(CLAVE, "plegado"); } catch { /* da igual */ } }
    alPlegar();
  }

  function escuchar() {
    if (hablando) { parar(); setHablando(false); return; }
    setPideToque(null);
    setHablando(true);
    decir(frase, {
      // «Y que continúe»: al acabar se pliega y queda el chat.
      alAcabar: () => { setHablando(false); setTimeout(() => plegar(true), 1200); },
      alBloquear: (reintentar) => { setHablando(false); setPideToque(() => reintentar); },
    });
  }

  if (plegado) {
    const ahora: TareaGuzzi = tarea ?? { estado: despierto ? "idle" : "waking", texto: "Aquí estoy. Dime qué hacemos." };
    return (
      <section aria-label="Guzzi" className="px-4 py-1 shrink-0 sticky top-14 z-20"
        style={{ background: "#0f1117", borderBottom: "1px solid #1e212b" }}>
        <div className="flex items-center gap-3 max-w-2xl mx-auto">
          <GuzziAvatar size={64} estado={ahora.estado} habla={false} />
          <p className="flex-1 min-w-0 text-[13px] truncate" style={{ color: tarea ? "#d9f99d" : "#94a3b8" }}>{ahora.texto}</p>
          {/* Descolgar siempre a mano, como en Meta AI: plegado también se llama. */}
          {alLlamar && (
            <button type="button" onClick={alLlamar} aria-label="Llamar a Guzzi" title="Llamar a Guzzi y hablar con él"
              className="w-9 h-9 rounded-full flex items-center justify-center shrink-0 transition hover:brightness-110"
              style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635)", color: "#0b1406" }}>
              <Phone size={16} aria-hidden="true" />
            </button>
          )}
          <button type="button" onClick={() => { alAbrir(); escuchar(); }}
            aria-label={dePago ? "Escuchar la presentación de Guzzi" : "Escuchar a Guzzi"} title="Escuchar a Guzzi"
            className="w-8 h-8 rounded-lg flex items-center justify-center shrink-0 transition hover:opacity-80"
            style={{ background: "rgba(163,230,53,0.08)", color: "#a3e635", border: "1px solid rgba(163,230,53,0.25)" }}>
            <Volume2 size={15} aria-hidden="true" />
          </button>
        </div>
      </section>
    );
  }

  return (
    <section aria-label="Guzzi" className="px-4 pt-3 pb-2 shrink-0"
      style={{ background: "radial-gradient(120% 90% at 20% 0%, rgba(163,230,53,0.10), transparent 60%), #0f1117", borderBottom: "1px solid #1e212b" }}>
      <div className="flex items-center gap-3 max-w-2xl mx-auto">
        <GuzziAvatar size={104} hablando={hablando} habla={false} estado={tarea?.estado} tareas={tarea ? undefined : TAREAS} className="sm:!w-[128px] sm:!h-[128px]" />
        <div className="flex-1 min-w-0">
          <div className="rounded-2xl px-3.5 py-2.5 text-[13px] leading-relaxed"
            style={{ background: "#1e212b", border: "1px solid #2d3142", color: "#e2e8f0", borderRadius: "4px 18px 18px 18px" }}
            aria-live="polite">
            {hablando
              ? textoDe(frase)
              : dePago
                ? "¡Hola! Con tu plan te cuento en 35 segundos cómo trabajamos, y seguimos."
                : "¡Hola! Soy Guzzi. Pulsa y te digo cómo empezar."}
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-2">
            <button type="button" onClick={pideToque ?? escuchar}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition hover:brightness-110"
              style={hablando
                ? { background: "#1e212b", color: "#cbd5e1", border: "1px solid #2d3142" }
                : { background: "linear-gradient(180deg, #d9f99d, #a3e635)", color: "#0b1406" }}>
              {pideToque ? "▶ Pulsa para oírlo" : hablando ? "■ Parar" : "▶ Escuchar"}
            </button>
            {alLlamar && (
              <button type="button" onClick={() => { if (hablando) { parar(); setHablando(false); } alLlamar(); }}
                aria-label="Llamar a Guzzi" title="Llamar a Guzzi y hablar con él"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition hover:brightness-110"
                style={{ background: "#1e212b", color: "#d9f99d", border: "1px solid rgba(163,230,53,0.45)" }}>
                <Phone size={13} aria-hidden="true" />Llamar
              </button>
            )}
            <button type="button" onClick={() => plegar(true)}
              className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium transition hover:opacity-80"
              style={{ color: "#64748b" }}>
              Ocultar
            </button>
          </div>
        </div>
      </div>
    </section>
  );
}
