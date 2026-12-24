"use client";

/**
 * lib/guzzi/voz-en-directo.ts — Hablar con Guzzi en tiempo real, en el navegador.
 *
 * Lo usan la voz de empresas (components/empresas/GuzziVoz, 17 dic 2026) y la
 * llamada de candidatos (components/guzzi/LlamadaGuzzi, 18 dic 2026).
 *
 * - Nuestro servidor da un pase de un uso con todo fijado (modelo,
 *   instrucciones, herramientas) y el navegador habla con Gemini Live directo:
 *   la voz no pasa por nuestro servidor ni se guarda.
 * - Micrófono a 16 kHz (public/guzzi/microfono-worklet.js); la voz de Guzzi
 *   llega a 24 kHz y suena aquí. Si se le interrumpe, se calla.
 * - Silenciar: el micrófono deja de mandar audio y el modelo sabe que se ha
 *   cortado (audioStreamEnd), así no se queda esperando a que acabes.
 * - `empezar` hay que llamarlo dentro del toque: el iPhone solo deja sonar
 *   audio de un contexto creado en un toque.
 *
 * Como la voz de Meta AI (estudio del 18 dic 2026), que es la que Michel toma de modelo:
 * - Se ve cuándo el micrófono te está oyendo (`teOigo`).
 * - Cortes: se le puede interrumpir en cualquier momento y se calla al instante.
 * - Silencio: si nadie habla en SILENCIO_PREGUNTA, Guzzi pregunta si sigues ahí; si
 *   tampoco contestas, cuelga solo para no gastar minutos (con el micro
 *   silenciado espera más, SILENCIO_MUDO, y no pregunta).
 * - Queda un minuto: lo avisa en pantalla y Guzzi lo dice y va cerrando.
 * - La pantalla no se apaga durante la llamada (Wake Lock), que en el móvil la cortaría.
 * - En iPhone el audio se para solo si entra una llamada, salta Siri o se cambia de app:
 *   al volver se pone en marcha otra vez (audioEnMarcha, 24 dic 2026).
 * - Lo hablado va saliendo turno a turno (`alTurno`) para escribirlo en el chat en directo.
 */

import { useEffect, useRef, useState } from "react";

export type EstadoVoz = "parado" | "conectando" | "escuchando" | "hablando";

export interface PaseVoz {
  pase: string;
  url: string;
  /** La configuración del pase: el navegador la repite al conectar. */
  setup: unknown;
  /** Lo que puede durar esta conversación. */
  segundos: number;
}

export interface PeticionHerramienta { id: string; name: string; args: unknown }

export interface TurnoVoz { quien: "tu" | "guzzi"; texto: string }

export interface TextosVoz {
  /** Se acabó el tiempo del pase. */
  tiempo: string;
  /** Se cortó la conexión. */
  cortado: string;
  /** No se pudo conectar. */
  fallo: string;
  /** El modelo avisa de que va a cerrar. */
  seAcaba: string;
  /** Colgó solo porque nadie hablaba. */
  silencio?: string;
  /** Queda un minuto de llamada. */
  ultimoMinuto?: string;
  /** El aparato no deja usar el micrófono: dónde se activa en ese aparato. */
  microfono?: string;
}

interface Opciones {
  /** Pide el pase a nuestro servidor. Si no se puede, lanza un Error con el texto para la persona. */
  pedirPase: () => Promise<PaseVoz>;
  /** Hace lo que pide el modelo y devuelve lo que se le contesta. */
  herramienta: (h: PeticionHerramienta) => Promise<Record<string, unknown>> | Record<string, unknown>;
  textos: TextosVoz;
  /** Ya se está hablando (Guzzi está al teléfono). */
  alConectar?: () => void;
  /** Un turno ya cerrado (habló uno y empezó el otro, o se colgó). */
  alTurno?: (t: TurnoVoz) => void;
  /** Al acabar por lo que sea (colgar, corte, tiempo): lo hablado y cuánto duró. */
  alAcabar?: (turnos: TurnoVoz[], segundos: number) => void;
}

/** Medidos con el micrófono del portátil y el falso de las pruebas: la voz pasa de 0,02, el silencio con supresión de ruido no llega a 0,006. */
const UMBRAL_VOZ = 0.012;
const SILENCIO_PREGUNTA = 40_000;
const SILENCIO_TRAS_PREGUNTA = 20_000;
const SILENCIO_MUDO = 120_000;
/**
 * LA VOZ SIN CORTES (18 dic 2026). Michel, en su Android: «se escucha y se corta, muchos
 * parpadeos». En su conversación salían como suyas frases de Guzzi («Busca el», «Dime.»):
 * el micrófono cogía a Guzzi por el altavoz, el modelo creía que le interrumpían y se callaba.
 * - COLCHON_S: cada respuesta empieza a sonar con este margen. Con 0,05 s, cualquier
 *   retraso de la red o del móvil se oía como un hueco.
 * - Mientras Guzzi suena (y COLA_ECO_MS después), el micro solo pasa si se habla
 *   claramente más fuerte que el eco de su voz, que se mide sobre la marcha (ver puertaEco).
 *   Lo que no pasa va como silencio: el modelo sigue oyendo, pero no su propia voz.
 */
const COLCHON_S = 0.25;
const COLA_ECO_MS = 400;
const PUERTA_MIN = 0.04;
const PUERTA_VECES_ECO = 3;
const AVISO_SILENCIO = "(Aviso de la app, no lo leas en voz alta: la persona lleva un rato sin decir nada. Pregúntale en una frase corta si sigue ahí.)";
const AVISO_ULTIMO_MINUTO = "(Aviso de la app, no lo leas en voz alta: queda un minuto de llamada. Díselo en una frase y ve cerrando con un consejo concreto.)";

/** Dos respuestas seguidas llegan pegadas («¡Hasta luego!¿Sigues ahí?»): un espacio tras el punto. */
const unir = (a: string, b: string) => a + (/[.!?…]$/.test(a) && /^[¿¡A-ZÁÉÍÓÚÑ]/.test(b) ? " " : "") + b;

/** Fuerza de un trozo del micro (0 a 1), mirando una de cada cuatro muestras. */
function fuerza(pcm: Int16Array): number {
  let suma = 0;
  for (let i = 0; i < pcm.length; i += 4) suma += pcm[i] * pcm[i];
  return Math.sqrt(suma / Math.ceil(pcm.length / 4)) / 0x8000;
}

/**
 * ¿Pasa este trozo del micro mientras suena Guzzi? Va aprendiendo lo fuerte que llega su eco:
 * sube despacio (si hablas encima, no se lo aprende enseguida) y baja rápido. Pasa lo que
 * supera PUERTA_VECES_ECO veces ese eco, y nunca menos de PUERTA_MIN.
 */
function puertaEco(r: { eco: number }, f: number): boolean {
  r.eco = f > r.eco ? r.eco * 0.95 + f * 0.05 : r.eco * 0.8 + f * 0.2;
  return f > Math.max(PUERTA_MIN, r.eco * PUERTA_VECES_ECO);
}

function aBase64(buf: ArrayBuffer): string {
  const b = new Uint8Array(buf);
  let s = "";
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
}

interface Recursos {
  ws?: WebSocket; ctx?: AudioContext; mic?: MediaStream; suenan: Set<AudioBufferSourceNode>;
  siguiente: number; fin?: ReturnType<typeof setTimeout>; reloj?: ReturnType<typeof setInterval>;
  ultimo?: ReturnType<typeof setTimeout>; pantalla?: WakeLockSentinel;
  parando: boolean; silenciado: boolean; inicio: number; turnos: TurnoVoz[];
  /** Última vez que habló alguien (tú o Guzzi), última vez que se te oyó y si ya preguntó si sigues ahí. */
  ultimaVoz: number; vozTuya: number; teOigo: boolean; preguntado: number;
  /** Lo fuerte que llega el eco de Guzzi al micro (media que sube despacio y baja rápido). */
  eco: number;
}
const nuevos = (): Recursos => ({
  suenan: new Set(), siguiente: 0, parando: false, silenciado: false, inicio: 0, turnos: [],
  ultimaVoz: 0, vozTuya: 0, teOigo: false, preguntado: 0, eco: 0,
});

/** Que la pantalla no se apague: en el móvil, al bloquearse, se corta el micrófono. */
async function pantallaEncendida(r: Recursos) {
  if (!("wakeLock" in navigator) || document.visibilityState !== "visible") return;
  try { r.pantalla = await navigator.wakeLock.request("screen"); } catch { /* sin permiso o sin batería */ }
}

/**
 * El audio, en marcha. El iPhone lo deja en «suspended» o «interrupted» al salir el permiso
 * del micrófono, al entrar una llamada o al cambiar de app, y no vuelve solo: Guzzi se
 * quedaba mudo y sin oír, con la llamada abierta gastando minutos.
 */
function audioEnMarcha(r: Recursos) {
  if (!r.ctx || r.parando || r.ctx.state === "running" || r.ctx.state === "closed") return;
  r.ctx.resume().catch(() => { /* sigue ocupado: se reintenta al volver o al cambiar de estado */ });
}

export function usarVozEnDirecto({ pedirPase, herramienta, textos, alConectar, alTurno, alAcabar }: Opciones) {
  const [estado, setEstado] = useState<EstadoVoz>("parado");
  const [subtitulo, setSubtitulo] = useState("");
  const [aviso, setAviso] = useState("");
  const [silenciado, setSilenciado] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [teOigo, setTeOigo] = useState(false);
  const recursos = useRef<Recursos>(nuevos());
  // Las funciones de quien lo usa cambian en cada pintado: se leen al momento.
  const opciones = useRef({ pedirPase, herramienta, textos, alConectar, alTurno, alAcabar });
  opciones.current = { pedirPase, herramienta, textos, alConectar, alTurno, alAcabar };

  useEffect(() => () => parar(), []); // eslint-disable-line react-hooks/exhaustive-deps

  // Al volver a la pestaña, el navegador ha soltado el bloqueo de pantalla (se vuelve a
  // pedir) y el iPhone ha parado el audio (se pone en marcha).
  useEffect(() => {
    const volver = () => {
      const r = recursos.current;
      if (!r.inicio || r.parando || document.visibilityState !== "visible") return;
      pantallaEncendida(r);
      audioEnMarcha(r);
    };
    document.addEventListener("visibilitychange", volver);
    return () => document.removeEventListener("visibilitychange", volver);
  }, []);

  function cerrarTurno(t: TurnoVoz | undefined) {
    const texto = t?.texto.trim();
    if (t && texto) opciones.current.alTurno?.({ quien: t.quien, texto });
  }

  function callarGuzzi() {
    const r = recursos.current;
    r.suenan.forEach((s) => { try { s.stop(); } catch { /* ya parado */ } });
    r.suenan.clear();
    r.siguiente = 0;
  }

  function apuntar(quien: TurnoVoz["quien"], texto: string) {
    const t = recursos.current.turnos;
    const ultimo = t[t.length - 1];
    if (ultimo?.quien === quien) ultimo.texto = unir(ultimo.texto, texto);
    else { cerrarTurno(ultimo); t.push({ quien, texto }); }
  }

  function parar(motivo = "") {
    const r = recursos.current;
    if (r.parando) return;
    r.parando = true;
    callarGuzzi();
    if (r.fin) clearTimeout(r.fin);
    if (r.ultimo) clearTimeout(r.ultimo);
    if (r.reloj) clearInterval(r.reloj);
    r.pantalla?.release().catch(() => {});
    try { r.ws?.close(); } catch { /* ya cerrado */ }
    r.mic?.getTracks().forEach((t) => t.stop());
    r.ctx?.close().catch(() => {});
    const duro = r.inicio ? Math.round((Date.now() - r.inicio) / 1000) : 0;
    const turnos = r.turnos.map((t) => ({ ...t, texto: t.texto.trim() })).filter((t) => t.texto);
    cerrarTurno(r.turnos[r.turnos.length - 1]);
    recursos.current = nuevos();
    setEstado("parado");
    setSilenciado(false);
    setTeOigo(false);
    setAviso(motivo); // sin motivo se borra: «queda un minuto» no tiene que quedarse tras colgar
    if (r.ws || r.mic) opciones.current.alAcabar?.(turnos, duro);
  }

  /** ¿Te está oyendo? Con cada trozo de 40 ms del micrófono; solo repinta cuando cambia. */
  function medirVoz(r: Recursos, f: number) {
    const ahora = Date.now();
    if (f > UMBRAL_VOZ) {
      r.vozTuya = ahora;
      r.ultimaVoz = ahora;
      r.preguntado = 0;
    }
    const oye = ahora - r.vozTuya < 350;
    if (oye !== r.teOigo) { r.teOigo = oye; setTeOigo(oye); }
  }

  /** Cada segundo: el reloj y qué hacer si nadie habla. */
  function cadaSegundo(r: Recursos, enviar: (m: unknown) => void) {
    const ahora = Date.now();
    setSegundos(Math.round((ahora - r.inicio) / 1000));
    if (r.suenan.size > 0) r.ultimaVoz = ahora;
    const callado = ahora - r.ultimaVoz;
    const textoSilencio = opciones.current.textos.silencio
      || "He colgado porque no se oía a nadie, así no se gastan tus minutos. Llámame cuando quieras.";
    if (r.silenciado) {
      if (callado > SILENCIO_MUDO) parar(textoSilencio);
      return;
    }
    if (!r.preguntado && callado > SILENCIO_PREGUNTA) {
      r.preguntado = ahora;
      enviar({ clientContent: { turns: [{ role: "user", parts: [{ text: AVISO_SILENCIO }] }], turnComplete: true } });
    } else if (r.preguntado && ahora - Math.max(r.ultimaVoz, r.preguntado) > SILENCIO_TRAS_PREGUNTA) {
      parar(textoSilencio);
    }
  }

  function silenciar(si: boolean) {
    const r = recursos.current;
    r.silenciado = si;
    r.ultimaVoz = Date.now(); // tocar el botón es estar ahí
    r.mic?.getAudioTracks().forEach((t) => { t.enabled = !si; });
    if (si && r.teOigo) { r.teOigo = false; setTeOigo(false); }
    if (si && r.ws?.readyState === WebSocket.OPEN) r.ws.send(JSON.stringify({ realtimeInput: { audioStreamEnd: true } }));
    setSilenciado(si);
  }

  async function empezar() {
    if (estado !== "parado") return;
    setAviso("");
    setSubtitulo("");
    setSegundos(0);
    setEstado("conectando");
    const r = recursos.current;
    try {
      // El audio tiene que arrancar dentro del toque (iPhone): primero el contexto.
      const ctx = new AudioContext();
      r.ctx = ctx;
      audioEnMarcha(r);
      ctx.onstatechange = () => { if (document.visibilityState === "visible") audioEnMarcha(r); };
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      r.mic = mic;
      if (r.parando) { mic.getTracks().forEach((t) => t.stop()); return; }
      audioEnMarcha(r); // el permiso del micrófono lo ha podido parar
      // El móvil se queda el micrófono (otra llamada, otra app): mejor decirlo que seguir sin oír.
      mic.getAudioTracks()[0]?.addEventListener("ended", () => {
        if (recursos.current === r) parar("El móvil ha cortado el micrófono, quizá por otra llamada o por otra app. Vuelve a llamarme cuando quieras.");
      });
      const d = await opciones.current.pedirPase();
      if (r.parando) return;

      await ctx.audioWorklet.addModule("/guzzi/microfono-worklet.js");
      const micro = new AudioWorkletNode(ctx, "guzzi-microfono");
      const mudo = ctx.createGain();
      mudo.gain.value = 0;
      ctx.createMediaStreamSource(mic).connect(micro).connect(mudo).connect(ctx.destination);

      const ws = new WebSocket(`${d.url}?access_token=${encodeURIComponent(d.pase)}`);
      // Binario como ArrayBuffer y leído al momento: con Blob, cada mensaje se leía por su
      // cuenta y dos trozos de voz podían colarse uno delante del otro.
      ws.binaryType = "arraybuffer";
      const lector = new TextDecoder();
      const silencio = aBase64(new Int16Array(640).buffer);
      r.ws = ws;
      const enviar = (m: unknown) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
      ws.onopen = () => enviar({ setup: d.setup });
      const cortado = (texto: string) => { if (recursos.current === r && !r.parando) parar(texto); };
      ws.onerror = () => cortado(opciones.current.textos.fallo);
      // Google cierra con 1011 y «quota» cuando la clave se queda sin cupo (18 dic 2026: todas
      // las llamadas de la noche se cortaban al empezar y decía «se ha cortado»).
      ws.onclose = (e) => cortado(e.code === 1011 && /quota/i.test(e.reason)
        ? "Ahora mismo Guzzi no puede coger llamadas. Escríbele aquí y te contesta igual, o prueba a llamar más tarde."
        : opciones.current.textos.cortado);
      ws.onmessage = (ev) => {
        const m = JSON.parse(typeof ev.data === "string" ? ev.data : lector.decode(ev.data as ArrayBuffer));
        if (m.setupComplete) {
          micro.port.onmessage = (e: MessageEvent<ArrayBuffer>) => {
            if (r.silenciado) return;
            let f = fuerza(new Int16Array(e.data));
            const suenaGuzzi = r.suenan.size > 0 || ctx.currentTime < r.siguiente + COLA_ECO_MS / 1000;
            if (suenaGuzzi && !puertaEco(r, f)) f = 0;
            medirVoz(r, f);
            enviar({ realtimeInput: { audio: { data: f === 0 ? silencio : aBase64(e.data), mimeType: "audio/pcm;rate=16000" } } });
          };
          enviar({ clientContent: { turns: [{ role: "user", parts: [{ text: "Hola" }] }], turnComplete: true } });
          setEstado("escuchando");
          r.inicio = Date.now();
          r.ultimaVoz = r.inicio;
          r.reloj = setInterval(() => cadaSegundo(r, enviar), 1000);
          r.fin = setTimeout(() => parar(opciones.current.textos.tiempo), d.segundos * 1000);
          if (d.segundos > 90) {
            r.ultimo = setTimeout(() => {
              setAviso(opciones.current.textos.ultimoMinuto || "Queda un minuto de llamada.");
              enviar({ clientContent: { turns: [{ role: "user", parts: [{ text: AVISO_ULTIMO_MINUTO }] }], turnComplete: true } });
            }, (d.segundos - 60) * 1000);
          }
          pantallaEncendida(r);
          opciones.current.alConectar?.();
        }
        const sc = m.serverContent;
        if (sc) {
          // Le has cortado: se calla al momento y el subtítulo lo deja ver.
          if (sc.interrupted) { callarGuzzi(); setSubtitulo((s) => (s && !s.endsWith("…") ? `${s}…` : s)); }
          for (const p of sc.modelTurn?.parts || []) {
            const datos = p.inlineData?.data;
            if (!datos) continue;
            // PCM de 16 bits (little endian) a 24 kHz, directo del texto en base64.
            const bin = atob(datos);
            const n = bin.length >> 1;
            if (!n) continue;
            const audio = ctx.createBuffer(1, n, 24000);
            const canal = audio.getChannelData(0);
            for (let i = 0; i < n; i++) {
              const v = bin.charCodeAt(2 * i) | (bin.charCodeAt(2 * i + 1) << 8);
              canal[i] = (v >= 0x8000 ? v - 0x10000 : v) / 0x8000;
            }
            const s = ctx.createBufferSource();
            s.buffer = audio;
            s.connect(ctx.destination);
            // Seguido de lo anterior si aún suena; si no, con colchón (ver COLCHON_S).
            const ahora = ctx.currentTime;
            const cuando = r.siguiente > ahora ? r.siguiente : ahora + COLCHON_S;
            s.start(cuando);
            r.siguiente = cuando + audio.duration;
            r.suenan.add(s);
            setEstado("hablando");
            s.onended = () => { r.suenan.delete(s); if (r.suenan.size === 0 && !r.parando) setEstado("escuchando"); };
          }
          if (sc.inputTranscription?.text) apuntar("tu", sc.inputTranscription.text);
          if (sc.outputTranscription?.text) {
            const nuevoTurno = r.turnos[r.turnos.length - 1]?.quien !== "guzzi";
            apuntar("guzzi", sc.outputTranscription.text);
            const t = sc.outputTranscription.text as string;
            setSubtitulo((antes) => (nuevoTurno ? t : unir(antes, t)).slice(-400));
          }
        }
        if (m.toolCall) {
          void Promise.all((m.toolCall.functionCalls || []).map(async (fc: PeticionHerramienta) => {
            try {
              return { id: fc.id, name: fc.name, response: await opciones.current.herramienta(fc) };
            } catch {
              return { id: fc.id, name: fc.name, response: { error: "No ha salido bien. Dilo y sigue." } };
            }
          })).then((functionResponses) => enviar({ toolResponse: { functionResponses } }));
        }
        if (m.goAway) setAviso(opciones.current.textos.seAcaba);
      };
    } catch (e) {
      const err = e as Error;
      // AbortError: quien usa el hook ya ha avisado (por ejemplo, las ventajas de Esencial).
      if (err.name === "AbortError") { parar(); return; }
      // Los errores del micrófono vienen en inglés y no dicen qué hacer: cada uno con su porqué.
      const delMicro: Record<string, string> = {
        NotAllowedError: opciones.current.textos.microfono
          || "Para hablar con Guzzi hay que dejar usar el micrófono. También puedes escribírselo.",
        SecurityError: opciones.current.textos.microfono
          || "Para hablar con Guzzi hay que dejar usar el micrófono. También puedes escribírselo.",
        NotFoundError: "No encuentro ningún micrófono en este aparato. Puedes escribírselo a Guzzi.",
        NotReadableError: "El micrófono lo está usando otra app (una llamada, una grabación…). Ciérrala y vuelve a llamar.",
      };
      parar(delMicro[err.name] || err.message || opciones.current.textos.fallo);
    }
  }

  return { estado, subtitulo, aviso, silenciado, segundos, teOigo, empezar, colgar: () => parar(), silenciar };
}
