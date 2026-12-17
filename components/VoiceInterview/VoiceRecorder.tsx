"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import { isNativeIOS, isNative, plataforma } from "@/lib/utils/platform";
import { SpeechRecognition as VozNativa } from "@capgo/capacitor-speech-recognition";
import type { PluginListenerHandle } from "@capacitor/core";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
type SpeechRecognitionInstance = any;

interface VoiceRecorderProps {
  value: string;
  onChange: (text: string) => void;
  disabled?: boolean;
  placeholder?: string;
  /** Se avisa al abrir el micrófono: quien habla por el altavoz tiene que callarse. */
  alEscuchar?: () => void;
  /** El texto del botón del micrófono (en las entrevistas, «Responder con voz»). */
  textoBoton?: string;
}

export default function VoiceRecorder({
  value,
  onChange,
  disabled = false,
  placeholder = "Escribe tu respuesta aquí...",
  alEscuchar,
  textoBoton = "Responder con voz",
}: VoiceRecorderProps) {
  const [escuchando, setEscuchando] = useState(false);

  const [bloqueado, setBloqueado] = useState(false);
  const [errorVoz, setErrorVoz] = useState("");
  const [esIOS, setEsIOS] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionInstance | null>(null);
  /** "nativo" = plugin de Capacitor · "web" = API del navegador · "ninguno" = no hay dictado */
  const [modoVoz, setModoVoz] = useState<"nativo" | "web" | "ninguno" | "cargando">("cargando");
  const oyentesRef = useRef<PluginListenerHandle[]>([]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    setEsIOS(isNativeIOS() || /iPad|iPhone|iPod/.test(navigator.userAgent));

    // AQUI ESTABA LA MENTIRA, Y ES LA RAIZ DE TODO EL PROBLEMA.
    //
    // Antes bastaba con que existiera `webkitSpeechRecognition` para dar el
    // dictado por soportado. Y dentro del WebView de iOS ESA API EXISTE pero NO
    // FUNCIONA: es el fallo 239816 de WebKit, "Web Speech API doesn't work in
    // WKWebView, but webkitSpeechRecognition is still exposed".
    //
    // O sea que la aplicacion creia tener microfono, fallaba, y le decia al
    // usuario que fuera a Ajustes a dar un permiso que NO iba a arreglar nada.
    // La persona activaba el permiso, volvia, y seguia sin funcionar.
    //
    // Dentro de la app nativa se usa el plugin nativo; en el navegador, la API
    // del navegador. Y si no hay ninguno, se dice, en vez de mandar a nadie a
    // dar vueltas.
    if (isNative()) {
      VozNativa.available()
        .then(r => { setModoVoz(r.available ? "nativo" : "ninguno"); })
        .catch(() => setModoVoz("ninguno"));
      return;
    }
    const SR = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    setModoVoz(SR ? "web" : "ninguno");
  }, []);

  // Liberar al desmontar
  useEffect(() => {
    return () => {
      if (recognitionRef.current) {
        try { recognitionRef.current.stop(); } catch { /* ok */ }
      }
      // Los oyentes del plugin nativo no se van solos: si no se quitan, quedan
      // vivos y siguen escribiendo en un componente que ya no existe.
      for (const o of oyentesRef.current) { void o.remove().catch(() => { /* ok */ }); }
      oyentesRef.current = [];
      if (isNative()) { void VozNativa.stop().catch(() => { /* ok */ }); }
    };
  }, []);

  const iniciarReconocimiento = useCallback(() => {
    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SR) return;

    setErrorVoz("");
    setBloqueado(false);

    const r = new SR();
    r.lang = "es-ES";
    r.interimResults = true;
    r.continuous = true;
    r.maxAlternatives = 1;

    let final = "";
    r.onresult = (e: any) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        if (e.results[i].isFinal) {
          final += e.results[i][0].transcript + " ";
        } else {
          interim += e.results[i][0].transcript;
        }
      }
      onChange((final + interim).trim());
    };

    r.onerror = (e: any) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") {
        setBloqueado(true);
        setErrorVoz("Micrófono bloqueado. Sigue las instrucciones de abajo.");
      } else if (e.error === "no-speech") {
        setErrorVoz("No se detectó voz. Pulsa el botón e intenta de nuevo.");
      } else if (e.error === "network") {
        setErrorVoz("Error de red. Comprueba tu conexión e inténtalo de nuevo.");
      } else if (e.error !== "aborted") {
        setErrorVoz(`Error: ${e.error}. Escribe tu respuesta arriba.`);
      }
      setEscuchando(false);
    };

    r.onend = () => setEscuchando(false);

    recognitionRef.current = r;
    try {
      r.start();
      setEscuchando(true);
    } catch {
      setErrorVoz("No se pudo iniciar el micrófono. Escribe tu respuesta arriba.");
    }
  }, [onChange]);

  /**
   * Dictado con el plugin NATIVO (iOS y Android).
   *
   * Aqui el permiso se pide de verdad: `requestPermissions()` abre el dialogo
   * del sistema. En Android mapea a RECORD_AUDIO —que hasta ahora ni siquiera
   * estaba declarado en el manifiesto, asi que era imposible concederlo— y en
   * iOS combina microfono y reconocimiento de voz, que son dos permisos
   * distintos.
   */
  const iniciarNativo = useCallback(async () => {
    setErrorVoz("");
    setBloqueado(false);
    try {
      let permiso = await VozNativa.checkPermissions();
      if (permiso.speechRecognition !== "granted") {
        permiso = await VozNativa.requestPermissions();
      }
      if (permiso.speechRecognition !== "granted") {
        setBloqueado(true);
        setErrorVoz("Hace falta permiso de micrófono para dictar.");
        return;
      }

      // Se limpian los oyentes de una sesion anterior antes de abrir otra.
      for (const o of oyentesRef.current) { try { await o.remove(); } catch { /* ok */ } }
      oyentesRef.current = [];

      let texto = "";
      oyentesRef.current.push(
        await VozNativa.addListener("partialResults", (e) => {
          const t = e.matches?.[0];
          if (t) { texto = t; onChange(t); }
        }),
      );
      oyentesRef.current.push(
        await VozNativa.addListener("listeningState", (e) => {
          if (e.status === "stopped") setEscuchando(false);
        }),
      );
      oyentesRef.current.push(
        await VozNativa.addListener("error", (e) => {
          setErrorVoz(e.message || "No se pudo usar el micrófono. Escribe tu respuesta arriba.");
          setEscuchando(false);
        }),
      );

      setEscuchando(true);
      const r = await VozNativa.start({
        language: "es-ES",
        partialResults: true,
        popup: false,
      });
      // Con partialResults la promesa puede resolver al final con el texto
      // definitivo; si trae algo mejor que lo ultimo parcial, se usa.
      const definitivo = r?.matches?.[0];
      if (definitivo && definitivo !== texto) onChange(definitivo);
    } catch (e) {
      const msg = String((e as Error)?.message || e);
      // Si el usuario denegó el permiso, se dice claro y se ofrece Ajustes.
      if (/permission|denied|not.?allowed/i.test(msg)) {
        setBloqueado(true);
        setErrorVoz("Micrófono bloqueado.");
      } else {
        setErrorVoz("No se pudo iniciar el dictado. Escribe tu respuesta arriba.");
      }
      setEscuchando(false);
    }
  }, [onChange]);

  const pararEscucha = useCallback(() => {
    if (modoVoz === "nativo") {
      VozNativa.stop().catch(() => { /* ya parado */ });
    } else {
      recognitionRef.current?.stop();
    }
    setEscuchando(false);
  }, [modoVoz]);

  // Al contestar se deshabilita: el micrófono se cierra para que lo que diga
  // después el entrevistador por el altavoz no se cuele en la respuesta.
  useEffect(() => {
    if (disabled && escuchando) pararEscucha();
  }, [disabled, escuchando, pararEscucha]);

  const toggleVoz = useCallback(() => {
    if (escuchando) {
      pararEscucha();
      return;
    }

    alEscuchar?.();
    if (modoVoz === "nativo") { void iniciarNativo(); return; }

    const SR =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!SR) return;

    // Directo a SpeechRecognition.start() — gestiona su propio permiso
    // No usamos getUserMedia primero: en iOS son permisos separados y
    // llamar getUserMedia antes provoca el ciclo de bloqueo/desbloqueo.
    iniciarReconocimiento();
  }, [escuchando, modoVoz, iniciarNativo, iniciarReconocimiento, pararEscucha, alEscuchar]);

  const desbloquear = useCallback(() => {
    setBloqueado(false);
    setErrorVoz("");
    // Intentar de nuevo directamente
    iniciarReconocimiento();
  }, [iniciarReconocimiento]);

  const instruccionesDesbloqueo = esIOS
    ? "En iPhone/iPad: Ajustes → Privacidad → Micrófono → BuscayCurra → Activar. Luego vuelve aquí."
    : "En Chrome: toca el candado 🔒 en la barra de dirección → Permisos → Micrófono → Permitir. Recarga la página.";

  return (
    <div className="rounded-2xl p-4 space-y-3" style={{ background: "#1e212b", border: "1px solid #2d3142" }}>
      {/* Textarea siempre visible */}
      <textarea
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        rows={4}
        disabled={disabled}
        className="w-full text-sm resize-none outline-none"
        style={{ background: "transparent", color: "#e5e7eb", border: "none" }}
      />

      {/* Botón de voz — solo si hay soporte y no está bloqueado */}
      {(modoVoz === "nativo" || modoVoz === "web") && !bloqueado && (
        <div className="space-y-2">
          <button
            onClick={toggleVoz}
            disabled={disabled}
            aria-pressed={escuchando}
            className="w-full py-2.5 rounded-xl text-sm font-medium transition flex items-center justify-center gap-2"
            style={{
              background: escuchando ? "#dc2626" : "#0f1117",
              color: escuchando ? "#fff" : "#10b981",
              border: `1px solid ${escuchando ? "#dc2626" : "#10b981"}`,
              opacity: disabled ? 0.5 : 1,
            }}
          >
            {escuchando ? (
              <>
                <span className="inline-block w-2 h-2 rounded-full bg-red-400 animate-pulse" />
                Escuchando... (pulsa para parar)
              </>
            ) : (
              <>{textoBoton}</>
            )}
          </button>
          {errorVoz && (
            <p className="text-xs" style={{ color: "#f87171" }}>{errorVoz}</p>
          )}
          {escuchando && (
            <p className="text-xs text-center" style={{ color: "#6b7280" }}>
              Habla claramente al micrófono...
            </p>
          )}
        </div>
      )}

      {/* Estado bloqueado — instrucciones claras por plataforma */}
      {modoVoz === "web" && bloqueado && (
        <div className="space-y-3 p-3 rounded-xl" style={{ background: "rgba(239,68,68,0.06)", border: "1px solid rgba(239,68,68,0.18)" }}>
          <div className="flex items-center gap-2">
            <span style={{ fontSize: "16px" }}>🎙️</span>
            <p className="text-xs font-semibold" style={{ color: "#f87171" }}>Micrófono bloqueado</p>
          </div>
          {esIOS ? (
            <ol className="text-xs space-y-1 pl-1" style={{ color: "#9ca3af" }}>
              <li>1. Ve a <strong style={{ color: "#e5e7eb" }}>Ajustes</strong> del iPhone</li>
              <li>2. Busca <strong style={{ color: "#e5e7eb" }}>Privacidad → Micrófono</strong></li>
              <li>3. Activa el interruptor de <strong style={{ color: "#e5e7eb" }}>BuscayCurra</strong></li>
              <li>4. Vuelve aquí y pulsa <strong style={{ color: "#e5e7eb" }}>Intentar de nuevo</strong></li>
            </ol>
          ) : (
            <ol className="text-xs space-y-1 pl-1" style={{ color: "#9ca3af" }}>
              <li>1. Toca el <strong style={{ color: "#e5e7eb" }}>🔒 candado</strong> en la barra de dirección</li>
              <li>2. Selecciona <strong style={{ color: "#e5e7eb" }}>Permisos → Micrófono → Permitir</strong></li>
              <li>3. Pulsa <strong style={{ color: "#e5e7eb" }}>Recargar</strong> abajo</li>
            </ol>
          )}
          <div className="flex gap-2">
            {!esIOS && (
              <button
                onClick={() => window.location.reload()}
                className="flex-1 py-2 rounded-xl text-xs font-medium transition"
                style={{ background: "#1e212b", color: "#94a3b8", border: "1px solid #2d3142" }}
              >
                🔄 Recargar página
              </button>
            )}
            <button
              onClick={desbloquear}
              className="flex-1 py-2 rounded-xl text-xs font-medium transition"
              style={{ background: "rgba(239,68,68,0.1)", color: "#f87171", border: "1px solid rgba(239,68,68,0.25)" }}
            >
              {esIOS ? "🔓 Ya activé el permiso" : "🔓 Intentar de nuevo"}
            </button>
          </div>
          <p className="text-[11px] text-center" style={{ color: "#6b7280" }}>
            También puedes escribir tu respuesta directamente arriba ↑
          </p>
        </div>
      )}

      {/* Sin dictado. Se dice la verdad y ya esta: antes se mandaba a la gente
          a Ajustes a activar un permiso que no arreglaba nada. */}
      {modoVoz === "ninguno" && (
        <p className="text-xs" style={{ color: "#64748b" }}>
          {isNative()
            ? "El dictado no está disponible en este dispositivo. Escribe tu respuesta en el recuadro de arriba: se analiza igual."
            : "El dictado funciona en Chrome, Edge y Safari. Escribe tu respuesta en el recuadro de arriba."}
        </p>
      )}
    </div>
  );
}
