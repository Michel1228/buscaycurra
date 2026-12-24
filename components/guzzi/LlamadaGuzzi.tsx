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
 * - El gratis no tiene minutos: al pulsar le salen las ventajas de Esencial.
 *
 * Con la estructura de la voz de Meta AI, la que le gusta a Michel (18 dic 2026):
 * - Lo que se habla se va escribiendo en el chat mientras se habla, y las
 *   ofertas salen en la pantalla de la llamada en cuanto Guzzi las encuentra.
 * - «Ver el chat» minimiza sin colgar: queda una barra arriba con el tiempo,
 *   silenciar y colgar, y un toque vuelve a la llamada.
 * - El botón del micrófono se ilumina cuando te está oyendo.
 * - Cortes, silencio, último minuto y pantalla encendida: en voz-en-directo.
 *
 * Antes de la PRIMERA llamada se dice a dónde va la voz y se pide permiso (24 dic 2026):
 * lo exigen Apple (5.1.2(i): compartir datos con una IA de otra empresa) y el RGPD.
 * Si cambia lo que se manda a Google, cambia también /privacidad y PERMISO.
 */

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, Mic, MicOff, PhoneOff } from "lucide-react";
import GuzziAvatar from "@/components/GuzziAvatar";
import { usarVozEnDirecto, type TurnoVoz } from "@/lib/guzzi/voz-en-directo";
import { buscarOfertas, consultar, MINUTOS_LLAMADA, type OfertaLlamada } from "@/lib/guzzi/llamada";
import { plataforma } from "@/lib/utils/platform";

/**
 * La app de Android hasta la 1.0.8 no deja el micrófono a la web: Capacitor pide
 * también MODIFY_AUDIO_SETTINGS, que no estaba declarado, y Android lo deniega
 * sin preguntar aunque la persona haya dado el micrófono (18 dic 2026). La 1.0.9
 * lo declara y se identifica con «BuscayCurra-Android/» (capacitor.config.ts).
 */
const androidSinMicro = () => plataforma() === "android" && !/BuscayCurra-Android\//.test(navigator.userAgent);

/** Dónde se activa el micrófono en cada sitio, por si lo tiene quitado. */
function textoMicrofono(): string {
  const p = plataforma();
  if (p === "ios") return "El iPhone no deja usar el micrófono a la app. Actívalo en Ajustes › BuscayCurra › Micrófono y vuelve a llamar.";
  if (p === "android") return "Android no deja usar el micrófono a la app. Actívalo en Ajustes › Aplicaciones › BuscayCurra › Permisos › Micrófono y vuelve a llamar.";
  return "El navegador no deja usar el micrófono. Toca el candado junto a la dirección de la web, permite el micrófono y vuelve a llamar.";
}

export interface FinLlamada { turnos: TurnoVoz[]; segundos: number; ofertas: OfertaLlamada[] }

interface InfoLlamada { activo: boolean; minutos: number; plan: string }

const NO_AHORA = "Ahora no se puede llamar a Guzzi. Prueba en un rato o escríbele.";

/** Se acepta una vez en cada aparato. */
const PERMISO = "guzzi-llamada-permiso";
function permisoDado(): boolean {
  try { return !!localStorage.getItem(PERMISO); } catch { return false; }
}

export const reloj = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

export function usarLlamadaGuzzi({ logueado, alConectar, alTurno, alOfertas, alAcabar, alNoPoder }: {
  /** Con sesión: hasta entonces no se sabe si puede llamar. */
  logueado: boolean;
  /** Guzzi ya está al teléfono. */
  alConectar: () => void;
  /** Cada turno, en cuanto se cierra, para escribirlo en el chat. */
  alTurno: (t: TurnoVoz) => void;
  /** Ofertas nuevas que Guzzi acaba de encontrar. */
  alOfertas: (ofertas: OfertaLlamada[]) => void;
  /** Al colgar: lo hablado, cuánto duró y las ofertas vistas. */
  alAcabar: (fin: FinLlamada) => void;
  /** No se puede llamar: el texto para el chat y, si es el plan gratis, «llamada» para las ventajas. */
  alNoPoder: (texto: string, ventajas?: "llamada") => void;
}) {
  const [info, setInfo] = useState<InfoLlamada>({ activo: false, minutos: 0, plan: "free" });
  const [minimizada, setMinimizada] = useState(false);
  const [pidePermiso, setPidePermiso] = useState(false);
  const [ofertasVistas, setOfertasVistas] = useState<OfertaLlamada[]>([]);
  const reserva = useRef<string | null>(null);
  const colgado = useRef(false);
  const ofertas = useRef<OfertaLlamada[]>([]);

  const cargar = () => fetch("/api/gusi/llamada").then((r) => r.json())
    .then((d: Partial<InfoLlamada>) => setInfo({ activo: !!d.activo, minutos: d.minutos ?? 0, plan: d.plan ?? "free" }))
    .catch(() => {});
  // Al tener sesión, no solo al abrir: si se miraba antes de entrar, el botón no salía.
  useEffect(() => { if (logueado) cargar(); }, [logueado]);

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
      const d = await res.json().catch(() => ({})) as { id?: string; pase?: string; url?: string; setup?: unknown; segundos?: number; error?: string; ventajas?: string };
      if (d.ventajas === "llamada") {
        // Sin minutos del gratis: las ventajas de Esencial en el chat, y la llamada se cierra sin más aviso.
        alNoPoder(`${d.error || "Llamar a Guzzi es del plan Esencial."} Con Esencial hablas con él en directo, ${MINUTOS_LLAMADA.esencial} minutos al mes.`, "llamada");
        throw Object.assign(new Error(""), { name: "AbortError" });
      }
      if (!res.ok || !d.id || !d.pase || !d.url) throw new Error(d.error || NO_AHORA);
      // Si colgó mientras conectaba, se devuelven los minutos ya.
      if (colgado.current) avisarColgado(d.id);
      else reserva.current = d.id;
      return { pase: d.pase, url: d.url, setup: d.setup, segundos: d.segundos ?? 60 };
    },
    herramienta: async (fc) => {
      if (fc.name === "consultar") return consultar(fc.args);
      if (fc.name !== "buscar_ofertas") return { error: "Esa herramienta no existe." };
      const hecho = await buscarOfertas(fc.args);
      const nuevas = hecho.ofertas.filter((o) => !ofertas.current.some((x) => x.id === o.id));
      if (nuevas.length) {
        ofertas.current.push(...nuevas);
        setOfertasVistas([...ofertas.current]);
        alOfertas(nuevas);
      }
      return hecho.respuesta;
    },
    textos: {
      tiempo: "Se ha acabado el tiempo de esta llamada. Puedes volver a llamar si te quedan minutos, o escribirme.",
      cortado: "Se ha cortado la llamada. Si quieres, vuelve a llamar o escríbeme.",
      fallo: NO_AHORA,
      seAcaba: "La llamada se acaba en un momento.",
      silencio: "He colgado porque no se oía a nadie, así no se gastan tus minutos. Llámame cuando quieras.",
      ultimoMinuto: "Queda un minuto de llamada.",
      microfono: typeof window === "undefined" ? undefined : textoMicrofono(),
    },
    alConectar,
    alTurno,
    alAcabar: (turnos, segundos) => {
      colgado.current = true;
      if (reserva.current) { avisarColgado(reserva.current); reserva.current = null; }
      alAcabar({ turnos, segundos, ofertas: ofertas.current });
      ofertas.current = [];
      setOfertasVistas([]);
      setMinimizada(false);
    },
  });

  function llamar() {
    if (info.minutos <= 0) {
      if (info.plan === "free") {
        alNoPoder(`${MINUTOS_LLAMADA.free > 0 ? "Ya has hecho tu llamada de prueba de este mes." : "Llamar a Guzzi es del plan Esencial."} Con Esencial hablas con él en directo, ${MINUTOS_LLAMADA.esencial} minutos al mes.`, "llamada");
      }
      else alNoPoder("Ya has hablado tus minutos de llamada de este mes. El día 1 se recargan; mientras, escríbeme.");
      return;
    }
    if (androidSinMicro()) {
      alNoPoder("Para llamarme desde la app de Android hace falta actualizarla a la versión 1.0.9, que está llegando a Google Play: la de ahora no deja el micrófono a la llamada aunque tú lo hayas permitido. Mientras, puedes llamarme desde el navegador del móvil, en buscaycurra.es.");
      return;
    }
    if (!permisoDado()) { setPidePermiso(true); return; }
    arrancar();
  }

  function arrancar() {
    colgado.current = false;
    setMinimizada(false);
    voz.empezar();
  }

  /** La llamada arranca en este mismo toque: el iPhone solo deja sonar el audio así. */
  function contestarPermiso(si: boolean) {
    setPidePermiso(false);
    if (!si) return;
    try { localStorage.setItem(PERMISO, new Date().toISOString()); } catch { /* se volverá a preguntar */ }
    arrancar();
  }

  return { ...voz, info, llamar, minimizada, setMinimizada, ofertasVistas, pidePermiso, contestarPermiso };
}

type Llamada = ReturnType<typeof usarLlamadaGuzzi>;

export function PantallaLlamada({ llamada }: { llamada: Llamada }) {
  const { estado, subtitulo, aviso, silenciado, segundos, teOigo, colgar, silenciar, minimizada, setMinimizada, ofertasVistas, pidePermiso, contestarPermiso, info } = llamada;
  if (pidePermiso) {
    return (
      <div role="dialog" aria-modal="true" aria-label="Antes de llamar a Guzzi"
        className="fixed inset-0 z-[10000] flex items-end sm:items-center justify-center px-4 pt-4 pb-[max(1rem,env(safe-area-inset-bottom))]"
        style={{ background: "rgba(0,0,0,0.7)" }}>
        <div className="w-full max-w-md rounded-2xl p-5 space-y-3" style={{ background: "#1e212b", border: "1px solid #2d3142" }}>
          <p className="text-lg font-bold" style={{ color: "#f1f5f9" }}>Antes de llamar a Guzzi</p>
          <p className="text-sm leading-relaxed" style={{ color: "#cbd5e1" }}>
            Para hablar en directo, tu voz va a <strong>Google (Gemini)</strong>, la IA que le pone voz a Guzzi. También le llega
            tu nombre, lo que pone tu CV y lo que haces en la app, para poder ayudarte. Tu teléfono y tu correo no se los pasamos.
          </p>
          <p className="text-sm leading-relaxed" style={{ color: "#cbd5e1" }}>
            No guardamos el audio: lo que habláis queda escrito en tu chat. Te quedan {info.minutos} minutos este mes.
          </p>
          <Link href="/privacidad" className="inline-block text-sm underline" style={{ color: "#4ade80" }}>Política de privacidad</Link>
          <div className="flex gap-2 pt-1">
            <button type="button" onClick={() => contestarPermiso(false)} className="boton-cristal text-sm px-4 whitespace-nowrap" style={{ color: "#cbd5e1" }}>Ahora no</button>
            <button type="button" onClick={() => contestarPermiso(true)} className="boton-neon text-sm flex-1 whitespace-nowrap">Aceptar y llamar</button>
          </div>
        </div>
      </div>
    );
  }
  if (estado === "parado") return null;
  const linea = estado === "conectando" ? "Llamando a Guzzi…"
    : silenciado ? "Micrófono silenciado: Guzzi no te oye"
    : estado === "hablando" ? "Guzzi está hablando" : "Te escucho";

  // Minimizada: el chat a la vista y una barra arriba, como una llamada en curso en el móvil.
  if (minimizada) {
    return (
      <div role="region" aria-label="Llamada con Guzzi en curso"
        className="fixed left-0 right-0 z-[10000] flex justify-center px-3 pointer-events-none top-[max(0.5rem,env(safe-area-inset-top))]">
        <div className="pointer-events-auto flex items-center gap-1.5 rounded-full pl-1.5 pr-1.5 py-1.5 shadow-lg"
          style={{ background: "#14532d", border: "1px solid #22c55e" }}>
          <button type="button" onClick={() => setMinimizada(false)} aria-label="Volver a la llamada"
            className="flex items-center gap-2 rounded-full px-2.5 py-1.5 transition hover:brightness-110">
            <span className="w-2.5 h-2.5 rounded-full transition"
              style={{ background: estado === "hablando" || teOigo ? "#a3e635" : "#4ade80", boxShadow: estado === "hablando" || teOigo ? "0 0 0 4px rgba(163,230,53,0.35)" : "none" }} />
            <span className="text-sm font-semibold" style={{ color: "#f0fdf4" }}>Guzzi</span>
            <span className="text-sm tabular-nums" style={{ color: "#bbf7d0" }}>{reloj(segundos)}</span>
          </button>
          <button type="button" onClick={() => silenciar(!silenciado)} aria-pressed={silenciado}
            aria-label={silenciado ? "Activar micro" : "Silenciar"}
            className="w-9 h-9 rounded-full flex items-center justify-center"
            style={silenciado ? { background: "#f1f5f9", color: "#0b0e14" } : { background: "rgba(255,255,255,0.12)", color: "#f0fdf4" }}>
            {silenciado ? <MicOff size={17} aria-hidden="true" /> : <Mic size={17} aria-hidden="true" />}
          </button>
          <button type="button" onClick={colgar} aria-label="Colgar"
            className="w-9 h-9 rounded-full flex items-center justify-center" style={{ background: "#ef4444", color: "white" }}>
            <PhoneOff size={17} aria-hidden="true" />
          </button>
        </div>
      </div>
    );
  }

  const conOfertas = ofertasVistas.length > 0;
  return (
    <div role="dialog" aria-modal="true" aria-label="Llamada con Guzzi"
      className="fixed inset-0 z-[10000] flex flex-col items-center justify-between px-6 pt-[max(1.25rem,env(safe-area-inset-top))] pb-[max(2rem,env(safe-area-inset-bottom))]"
      style={{ background: "radial-gradient(90% 60% at 50% 30%, rgba(163,230,53,0.14), transparent 70%), #0b0e14" }}>
      <div className="w-full max-w-md">
        <button type="button" onClick={() => setMinimizada(true)} disabled={estado === "conectando"}
          className="flex items-center gap-1 text-sm rounded-lg px-2 py-1 -ml-2 transition hover:bg-white/5 disabled:opacity-0"
          style={{ color: "#cbd5e1" }}>
          <ChevronDown size={18} aria-hidden="true" /> Ver el chat
        </button>
        <div className="text-center space-y-1">
          <p className="text-lg font-bold" style={{ color: "#f1f5f9" }}>Guzzi</p>
          <p className="text-sm" style={{ color: silenciado ? "#fcd34d" : "#94a3b8" }} aria-live="polite">{linea}</p>
          {estado !== "conectando" && <p className="text-sm tabular-nums" style={{ color: "#64748b" }}>{reloj(segundos)}</p>}
        </div>
      </div>

      <div className="flex flex-col items-center gap-4 w-full max-w-md">
        <GuzziAvatar size={conOfertas ? 150 : 220} habla={false} estado={estado === "conectando" ? "waking" : "idle"} hablando={estado === "hablando"} />
        <p className="text-center text-[15px] leading-relaxed min-h-[4.5rem]" style={{ color: "#e2e8f0" }} aria-live="polite">
          {estado === "conectando" ? "" : subtitulo}
        </p>
        {conOfertas && (
          <div className="w-full space-y-1.5" aria-label="Ofertas de la llamada">
            {ofertasVistas.slice(-3).map((o) => (
              <div key={o.id} className="rounded-xl px-3 py-2" style={{ background: "#1e212b", border: "1px solid #2d3142" }}>
                <p className="text-sm font-semibold truncate" style={{ color: "#f1f5f9" }}>{o.titulo}</p>
                <p className="text-xs truncate" style={{ color: "#94a3b8" }}>{[o.empresa, o.ubicacion].filter(Boolean).join(" · ")}</p>
              </div>
            ))}
            <p className="text-[11px] text-center" style={{ color: "#64748b" }}>Te las dejo en el chat para mandar el CV.</p>
          </div>
        )}
        {aviso && <p role="alert" className="text-xs text-center" style={{ color: "#fcd34d" }}>{aviso}</p>}
      </div>

      <div className="w-full max-w-md space-y-4">
        <div className="flex items-start justify-center gap-14">
          <button type="button" onClick={() => silenciar(!silenciado)} disabled={estado === "conectando"}
            aria-pressed={silenciado} className="flex flex-col items-center gap-2 disabled:opacity-50">
            <span className="w-16 h-16 rounded-full flex items-center justify-center transition-shadow duration-150"
              style={silenciado ? { background: "#f1f5f9", color: "#0b0e14" }
                : { background: "#1e212b", color: "#f1f5f9", border: "1px solid #2d3142", boxShadow: teOigo ? "0 0 0 5px rgba(34,197,94,0.45)" : "none" }}>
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
          Hablas con Guzzi, un asistente con IA. No se guarda el audio. Lo que habláis se va escribiendo en el chat.
        </p>
      </div>
    </div>
  );
}
