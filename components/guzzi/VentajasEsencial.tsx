"use client";

/**
 * components/guzzi/VentajasEsencial.tsx — Lo que gana quien pasa a Esencial,
 * enseñado justo cuando choca con un límite del plan gratis.
 *
 * POR QUÉ (17 dic 2026, Michel). Al llegar al tope salía «👉 Ver planes» y ya
 * está: «no, tenemos que enseñarles directamente las ventajas». Aquí se ve lo
 * que tiene hoy y lo que tendría, con las cifras de lib/plan-limits.ts (la
 * misma fuente que cobra), y Guzzi lo cuenta de viva voz si se pulsa: es una
 * frase grabada una vez (lib/guzzi/voz-cabeza.ts), así que oírla no cuesta.
 *
 * En la app del iPhone no hay precio ni pago de Stripe (Apple 3.1.1): el
 * botón lleva a Mi Plan, donde se compra con Apple, y la frase es la versión
 * sin precio.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import GuzziAvatar from "@/components/GuzziAvatar";
import { decir, parar, textoDe } from "@/lib/guzzi/voz-cabeza";
import { LIMITS, DIAS_PRUEBA } from "@/lib/plan-limits";
import { MINUTOS_LLAMADA } from "@/lib/guzzi/llamada";
import { isNativeIOS } from "@/lib/utils/platform";
import { getSupabaseBrowser } from "@/lib/supabase-browser";

export type MotivoLimite = "envios" | "guzzi" | "carta" | "llamada";

const F = LIMITS.free;
const E = LIMITS.esencial;

/** Gratis → Esencial, fila a fila. Exportado para la prueba del sello. */
export const FILAS_VENTAJAS: { que: string; hoy: string; con: string }[] = [
  { que: "Envíos de CV", hoy: `${F.enviosCVDia} al día · ${F.enviosCVSemana} a la semana`, con: `${E.enviosCVDia} al día · ${E.enviosCVSemana} a la semana` },
  { que: "La carta", hoy: "la escribe la IA, pero no la ves", con: "la lees y la cambias antes de que salga" },
  { que: "Consultas a Guzzi", hoy: `${F.guzziMaxConsultasDia} al día`, con: `${E.guzziMaxConsultasDia} al día` },
  { que: "Ensayos de entrevista", hoy: `${F.entrevistasSemana} a la semana`, con: "sin límite" },
  { que: "CV mejorado con IA", hoy: `${F.cvConIAGratis}`, con: `${E.cvConIAGratis}` },
  { que: "Fotos a la cámara", hoy: `${F.camaraMaxUsos} al mes`, con: `${E.camaraMaxUsos} al mes` },
];

const TITULO: Record<MotivoLimite, string> = {
  envios: "Has usado los envíos del plan gratis",
  guzzi: "Has usado tus consultas de hoy",
  carta: "Ver la carta antes de que salga es de Esencial",
  llamada: "Llamar a Guzzi es de Esencial",
};

const NOTA: Record<MotivoLimite, string> = {
  envios: "El cupo se recarga solo. Si no quieres esperar, esto es lo que cambia:",
  guzzi: "Mañana se recargan. Si no quieres esperar, esto es lo que cambia:",
  carta: "Con el plan gratis la carta la escribe la IA en cada envío y sale sin que la veas. Esto es lo que cambia:",
  llamada: `Con Esencial hablas con Guzzi en directo, ${MINUTOS_LLAMADA.esencial} minutos al mes. Esto es lo que cambia:`,
};

export default function VentajasEsencial({ motivo, compacto = false }: { motivo: MotivoLimite; compacto?: boolean }) {
  const router = useRouter();
  const [ios, setIos] = useState(false);
  const [abierto, setAbierto] = useState(!compacto);
  const [hablando, setHablando] = useState(false);
  const [pideToque, setPideToque] = useState<null | (() => void)>(null);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const frase = ios ? "ventajas-ios" : "ventajas";

  useEffect(() => { setIos(isNativeIOS()); }, []);
  useEffect(() => () => { if (hablando) parar(); }, [hablando]);

  function escuchar() {
    if (hablando) { parar(); setHablando(false); return; }
    setPideToque(null);
    setHablando(true);
    decir(frase, {
      alAcabar: () => setHablando(false),
      alBloquear: (reintentar) => { setHablando(false); setPideToque(() => reintentar); },
    });
  }

  async function activar() {
    setError("");
    if (ios) { router.push("/app/perfil?tab=plan"); return; }
    setCargando(true);
    try {
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      if (!session) { router.push("/precios?plan=esencial"); return; }
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ plan: "esencial" }),
      });
      const data = await res.json().catch(() => ({})) as { url?: string; error?: string };
      if (res.ok && data.url) { window.location.href = data.url; return; }
      router.push("/precios?plan=esencial");
    } catch {
      setError("No se ha podido abrir el pago. Prueba desde Planes.");
    } finally {
      setCargando(false);
    }
  }

  if (!abierto) {
    return (
      <div className="rounded-xl px-3 py-2.5 flex items-center gap-2.5"
        style={{ background: "rgba(163,230,53,0.06)", border: "1px solid rgba(163,230,53,0.25)" }}>
        <GuzziAvatar size={40} habla={false} />
        <p className="text-xs flex-1" style={{ color: "#cbd5e1" }}>{NOTA[motivo].replace(" Esto es lo que cambia:", "")}</p>
        <button type="button" onClick={() => setAbierto(true)}
          className="text-xs font-semibold shrink-0 underline" style={{ color: "#a3e635" }}>
          Ver qué cambia
        </button>
      </div>
    );
  }

  return (
    <div className="rounded-2xl p-4 space-y-3"
      style={{ background: "linear-gradient(180deg, rgba(163,230,53,0.08), rgba(15,17,23,0.9))", border: "1px solid rgba(163,230,53,0.3)" }}>
      <div className="flex items-center gap-3">
        <GuzziAvatar size={76} hablando={hablando} habla={false} />
        <div className="min-w-0">
          <p className="text-sm font-bold" style={{ color: "#f1f5f9" }}>{TITULO[motivo]}</p>
          <p className="text-xs mt-0.5" style={{ color: "#94a3b8" }}>{NOTA[motivo]}</p>
        </div>
      </div>

      <table className="w-full text-xs" style={{ borderCollapse: "separate", borderSpacing: "0 4px" }}>
        <thead>
          <tr style={{ color: "#64748b" }}>
            <th className="text-left font-medium" scope="col"><span className="sr-only">Qué</span></th>
            <th className="text-left font-medium px-2" scope="col">Hoy (gratis)</th>
            <th className="text-left font-semibold" scope="col" style={{ color: "#a3e635" }}>Con Esencial</th>
          </tr>
        </thead>
        <tbody>
          {FILAS_VENTAJAS.map((f) => (
            <tr key={f.que}>
              <th scope="row" className="text-left font-medium pr-2 align-top" style={{ color: "#cbd5e1" }}>{f.que}</th>
              <td className="px-2 align-top" style={{ color: "#64748b" }}>{f.hoy}</td>
              <td className="align-top font-semibold" style={{ color: "#d9f99d" }}>{f.con}</td>
            </tr>
          ))}
        </tbody>
      </table>

      {hablando && (
        <p className="text-xs italic leading-relaxed" style={{ color: "#94a3b8" }} aria-live="polite">«{textoDe(frase)}»</p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={activar} disabled={cargando}
          className="btn-game px-4 py-2 text-sm disabled:opacity-60">
          {cargando ? "Abriendo…" : `Probar Esencial ${DIAS_PRUEBA} días gratis`}
        </button>
        <button type="button" onClick={pideToque ?? escuchar}
          className="px-3 py-2 rounded-lg text-xs font-semibold"
          style={{ background: "#1e212b", color: "#cbd5e1", border: "1px solid #2d3142" }}>
          {pideToque ? "▶ Pulsa para oír a Guzzi" : hablando ? "■ Parar" : "▶ Que me lo cuente Guzzi"}
        </button>
      </div>
      <p className="text-[11px]" style={{ color: "#64748b" }}>
        {ios
          ? `La primera vez, ${DIAS_PRUEBA} días gratis con tu cuenta de Apple. Si cancelas antes en Ajustes, no pagas nada.`
          : `La primera vez, ${DIAS_PRUEBA} días gratis; después, 2,99 €/mes (unos 10 céntimos al día). Te avisamos antes del primer cobro y lo dejas cuando quieras.`}
      </p>
      {error && <p className="text-xs" style={{ color: "#ef4444" }}>{error}</p>}
    </div>
  );
}
