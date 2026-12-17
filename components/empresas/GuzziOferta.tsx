"use client";

/**
 * Guzzi redacta la oferta con la empresa, encima del formulario de /empresas/publicar
 * (piloto, 17 dic 2026). Solo sale si /api/empresas/oferta-guzzi dice que está activo.
 *
 * La empresa escribe o dicta (VoiceRecorder: el dictado del móvil o del navegador,
 * sin coste de API). Guzzi rellena la ficha campo a campo y pregunta lo que falta;
 * cada cambio pasa al formulario de abajo, que es donde se revisa y se manda.
 *
 * La conversación no se guarda en ningún sitio. La ficha se guarda solo en este
 * dispositivo, para no perderla si caduca la sesión a mitad.
 */
import { useEffect, useState } from "react";
import { Sparkles, Eye } from "lucide-react";
import VoiceRecorder from "@/components/VoiceInterview/VoiceRecorder";
import GuzziVoz from "@/components/empresas/GuzziVoz";
import { BORRADOR_VACIO, borradorDe, camposDelFormulario, type BorradorOferta } from "@/lib/empresas/borrador-oferta";

const CLAVE = "guzzi-oferta-borrador";

/** Para cuando la oferta ya se ha mandado. */
export function olvidarBorrador() {
  try { localStorage.removeItem(CLAVE); } catch { /* sin almacenamiento: no había nada */ }
}

type Campos = ReturnType<typeof camposDelFormulario>;

export default function GuzziOferta({ alAplicar }: { alAplicar: (campos: Campos) => void }) {
  const [activo, setActivo] = useState(false);
  const [borrador, setBorrador] = useState<BorradorOferta>(BORRADOR_VACIO);
  const [texto, setTexto] = useState("");
  const [mensajes, setMensajes] = useState<{ de: "empresa" | "guzzi"; texto: string }[]>([]);
  const [preguntas, setPreguntas] = useState<string[]>([]);
  const [pensando, setPensando] = useState(false);
  const [error, setError] = useState("");
  const [caducada, setCaducada] = useState(false);

  useEffect(() => {
    fetch("/api/empresas/oferta-guzzi").then((r) => r.json()).then((d: { activo?: boolean }) => {
      if (!d.activo) return;
      setActivo(true);
      try {
        const guardado = localStorage.getItem(CLAVE);
        if (guardado) {
          const b = borradorDe(JSON.parse(guardado));
          setBorrador(b);
          alAplicar(camposDelFormulario(b));
        }
      } catch { /* ficha guardada ilegible: se empieza de cero */ }
    }).catch(() => {});
    // alAplicar solo hace falta al cargar la ficha guardada.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!activo) return null;

  const contar = async () => {
    const dicho = texto.trim();
    if (!dicho || pensando) return;
    setPensando(true); setError(""); setCaducada(false);
    try {
      const r = await fetch("/api/empresas/oferta-guzzi", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texto: dicho, borrador }),
      });
      const d = await r.json().catch(() => ({})) as { borrador?: BorradorOferta; preguntas?: string[]; mensaje?: string; error?: string };
      if (r.status === 401) { setCaducada(true); return; }
      if (!r.ok || !d.borrador) { setError(d.error || "Guzzi no ha podido contestar ahora. Prueba otra vez."); return; }
      setBorrador(d.borrador);
      setPreguntas(d.preguntas || []);
      setMensajes((m) => [...m, { de: "empresa", texto: dicho }, { de: "guzzi", texto: d.mensaje || "" }]);
      setTexto("");
      alAplicar(camposDelFormulario(d.borrador));
      try { localStorage.setItem(CLAVE, JSON.stringify(d.borrador)); } catch { /* sin almacenamiento: sigue en pantalla */ }
    } catch {
      setError("Se ha cortado la conexión. Lo que has escrito sigue ahí: prueba otra vez.");
    } finally { setPensando(false); }
  };

  // Lo que cambia hablando con Guzzi (GuzziVoz, fase 0) pasa por el mismo sitio que lo escrito.
  const deVoz = (b: BorradorOferta, p: string[]) => {
    setBorrador(b);
    setPreguntas(p);
    alAplicar(camposDelFormulario(b));
    try { localStorage.setItem(CLAVE, JSON.stringify(b)); } catch { /* sin almacenamiento: sigue en pantalla */ }
  };

  const sinIndicar = <span style={{ color: "#64748b" }}>sin indicar</span>;
  const hayFicha = JSON.stringify(borrador) !== JSON.stringify(BORRADOR_VACIO);

  return (
    <section className="card-game p-6 space-y-4" aria-labelledby="guzzi-oferta-titulo">
      <div>
        <h2 id="guzzi-oferta-titulo" className="text-sm font-bold flex items-center gap-1.5" style={{ color: "#22c55e" }}>
          <Sparkles size={14} aria-hidden="true" />Cuéntaselo a Guzzi
        </h2>
        <p className="text-xs mt-1" style={{ color: "#94a3b8" }}>
          Escribe o dicta qué persona necesitas, como se lo dirías a alguien. Guzzi rellena la oferta de abajo y te pregunta lo que falte. No se manda nada hasta que pulses el botón.
        </p>
      </div>

      <GuzziVoz borrador={borrador} alCambiar={deVoz} />

      {mensajes.length > 0 && (
        <ol className="space-y-2" aria-live="polite">
          {mensajes.slice(-6).map((m, i) => (
            <li key={i} className="text-sm rounded-xl px-3 py-2"
              style={m.de === "guzzi"
                ? { background: "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.2)", color: "#f1f5f9" }
                : { background: "#111827", border: "1px solid #2d3142", color: "#cbd5e1" }}>
              <span className="sr-only">{m.de === "guzzi" ? "Guzzi: " : "Tú: "}</span>{m.texto}
            </li>
          ))}
        </ol>
      )}

      <VoiceRecorder value={texto} onChange={setTexto} disabled={pensando} textoBoton="Dictar con la voz"
        placeholder="Por ejemplo: necesito una persona para el almacén de Getafe, de lunes a viernes por la mañana…" />

      {caducada && (
        <p role="alert" className="text-sm" style={{ color: "#fcd34d" }}>
          Tu sesión ha caducado. <a href="/auth/login?redirect=%2Fempresas%2Fpublicar" className="underline">Vuelve a entrar</a>: la ficha sigue guardada en este dispositivo.
        </p>
      )}
      {error && <p role="alert" className="text-sm" style={{ color: "#f87171" }}>{error}</p>}

      <button type="button" onClick={contar} disabled={pensando || !texto.trim()}
        className="w-full font-bold py-3 rounded-xl text-sm"
        style={{ background: pensando || !texto.trim() ? "#1e212b" : "linear-gradient(135deg, #22c55e, #5cb848)", color: pensando || !texto.trim() ? "#64748b" : "#1a1a12" }}>
        {pensando ? "Guzzi está pensando…" : "Contárselo a Guzzi"}
      </button>

      {preguntas.length > 0 && (
        <div>
          <p className="text-xs font-semibold mb-1.5" style={{ color: "#94a3b8" }}>Te falta decirme:</p>
          <ul className="space-y-1">
            {preguntas.map((p) => <li key={p} className="text-xs" style={{ color: "#cbd5e1" }}>• {p}</li>)}
          </ul>
        </div>
      )}

      {hayFicha && (
        <div className="rounded-xl p-4 space-y-2" style={{ background: "#0f1117", border: "1px solid #2d3142" }}>
          <p className="text-xs font-semibold flex items-center gap-1.5" style={{ color: "#94a3b8" }}>
            <Eye size={12} aria-hidden="true" />Así la verá el candidato
          </p>
          <p className="text-base font-bold" style={{ color: "#f1f5f9" }}>{borrador.puesto || sinIndicar}</p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm" style={{ color: "#cbd5e1" }}>
            <dt style={{ color: "#94a3b8" }}>Dónde</dt><dd>{borrador.municipio || sinIndicar}</dd>
            <dt style={{ color: "#94a3b8" }}>Horario</dt><dd>{borrador.horario || sinIndicar}</dd>
            <dt style={{ color: "#94a3b8" }}>Jornada</dt><dd>{borrador.jornada || sinIndicar}</dd>
            <dt style={{ color: "#94a3b8" }}>Salario</dt><dd>{borrador.salario || sinIndicar}</dd>
            <dt style={{ color: "#94a3b8" }}>Empieza</dt><dd>{borrador.incorporacion || sinIndicar}</dd>
          </dl>
          {borrador.tareas.length > 0 && (
            <div><p className="text-xs font-semibold" style={{ color: "#94a3b8" }}>Tareas</p>
              <ul className="text-sm" style={{ color: "#cbd5e1" }}>{borrador.tareas.map((t) => <li key={t}>• {t}</li>)}</ul></div>
          )}
          <div><p className="text-xs font-semibold" style={{ color: "#94a3b8" }}>Imprescindible</p>
            {borrador.requisitos.length ? <ul className="text-sm" style={{ color: "#cbd5e1" }}>{borrador.requisitos.map((t) => <li key={t}>• {t}</li>)}</ul>
              : <p className="text-sm">{borrador.sinRequisitos ? <span style={{ color: "#cbd5e1" }}>Nada: sin requisitos previos</span> : sinIndicar}</p>}</div>
          {borrador.preferencias.length > 0 && (
            <div><p className="text-xs font-semibold" style={{ color: "#94a3b8" }}>Se valora</p>
              <ul className="text-sm" style={{ color: "#cbd5e1" }}>{borrador.preferencias.map((t) => <li key={t}>• {t}</li>)}</ul></div>
          )}
        </div>
      )}
    </section>
  );
}
