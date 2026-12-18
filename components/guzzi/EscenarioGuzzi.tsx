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
 * 0 €. Al acabar, el escenario se pliega solo y la conversación sigue; se
 * vuelve a abrir con el botón de la cabecera. Quien ya la oyó una vez entra
 * con el escenario plegado (se recuerda en el navegador).
 */

import { useEffect, useState } from "react";
import { Phone } from "lucide-react";
import GuzziAvatar, { type EstadoGuzzi } from "@/components/GuzziAvatar";
import { decir, parar, textoDe, type FraseGuzzi } from "@/lib/guzzi/voz-cabeza";

const CLAVE = "guzzi-escenario";
// Mientras no habla, Guzzi va haciendo cosas: teclea, juega con burbujas, celebra con su capa y se despereza.
const TAREAS: EstadoGuzzi[] = ["working", "making", "celebrating", "waking"];

export function escenarioPlegadoGuardado(): boolean {
  try { return localStorage.getItem(CLAVE) === "plegado"; } catch { return false; }
}

export default function EscenarioGuzzi({ dePago, alPlegar, alLlamar }: {
  dePago: boolean;
  alPlegar: () => void;
  /** Llamar a Guzzi y hablar con él en tiempo real (solo si está encendido). */
  alLlamar?: () => void;
}) {
  const frase: FraseGuzzi = dePago ? "presentacion" : "saludo";
  const [hablando, setHablando] = useState(false);
  const [pideToque, setPideToque] = useState<null | (() => void)>(null);

  useEffect(() => () => parar(), []);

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

  return (
    <section aria-label="Guzzi" className="px-4 pt-3 pb-2 shrink-0"
      style={{ background: "radial-gradient(120% 90% at 20% 0%, rgba(163,230,53,0.10), transparent 60%), #0f1117", borderBottom: "1px solid #1e212b" }}>
      <div className="flex items-center gap-3 max-w-2xl mx-auto">
        <GuzziAvatar size={104} hablando={hablando} habla={false} tareas={TAREAS} className="sm:!w-[128px] sm:!h-[128px]" />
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
          <div className="flex items-center gap-2 mt-2">
            <button type="button" onClick={pideToque ?? escuchar}
              className="px-3 py-1.5 rounded-lg text-xs font-semibold transition hover:brightness-110"
              style={hablando
                ? { background: "#1e212b", color: "#cbd5e1", border: "1px solid #2d3142" }
                : { background: "linear-gradient(180deg, #d9f99d, #a3e635)", color: "#0b1406" }}>
              {pideToque ? "▶ Pulsa para oírlo" : hablando ? "■ Parar" : dePago ? "▶ Escuchar la presentación" : "▶ Escuchar a Guzzi"}
            </button>
            {alLlamar && (
              <button type="button" onClick={() => { if (hablando) { parar(); setHablando(false); } alLlamar(); }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition hover:brightness-110"
                style={{ background: "#1e212b", color: "#d9f99d", border: "1px solid rgba(163,230,53,0.45)" }}>
                <Phone size={13} aria-hidden="true" />Llamar a Guzzi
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
