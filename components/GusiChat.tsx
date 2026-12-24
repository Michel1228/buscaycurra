"use client";

/**
 * GusiChat — Chatbot flotante "Guzzi"
 * Centro de control de BuscayCurra:
 * - Chat libre IA sobre empleo
 * - Crear CV paso a paso (entrevista guiada)
 * - Subir CV desde el chat
 * - Buscar ofertas de trabajo
 * - Envío automático de CVs (EL FUERTE)
 * - Consejos de foto con prompts GPT
 * - Preparar entrevistas
 */

import { useState, useRef, useEffect, useCallback, useMemo } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowser } from "@/lib/supabase-browser";
import GuzziAvatar from "@/components/GuzziAvatar";
import EscenarioGuzzi, { escenarioPlegadoGuardado, type TareaGuzzi } from "@/components/guzzi/EscenarioGuzzi";
import VentajasEsencial, { type MotivoLimite } from "@/components/guzzi/VentajasEsencial";
import { usarLlamadaGuzzi, PantallaLlamada, reloj } from "@/components/guzzi/LlamadaGuzzi";
import ChatSendPanel from "@/components/ChatSendPanel";
import { PreguntaAvisos } from "@/components/AvisosMovil";
import { confirmarEnvioADireccion } from "@/lib/confirmar-direccion";
import { ciudadParaBuscarEmpresa } from "@/lib/job-search/ciudad-oferta";
import { dondeEstoy } from "@/lib/origen/donde-estoy";
import { esOfertaDePortal } from "@/lib/job-search/portales-empleo";
import { Zap, Compass, Sparkles, Mic, Plane, Home, Image, Upload, Pin, Mail, Inbox, ChartColumn, Gem, Paperclip, Camera, Phone, type LucideIcon, ChevronDown, ChevronUp } from "lucide-react";

// Mapa de palabras clave → id de país en /app/emigrar
const LOCATION_TO_PAIS: Record<string, string> = {
  "reino unido": "uk", "uk": "uk", "london": "uk", "londres": "uk", "england": "uk", "manchester": "uk",
  "alemania": "alemania", "germany": "alemania", "berlin": "alemania", "berlín": "alemania", "munich": "alemania", "münchen": "alemania",
  "francia": "francia", "france": "francia", "paris": "francia", "parís": "francia", "lyon": "francia",
  "irlanda": "irlanda", "ireland": "irlanda", "dublin": "irlanda", "dublín": "irlanda",
  "países bajos": "paises_bajos", "paises bajos": "paises_bajos", "netherlands": "paises_bajos", "holanda": "paises_bajos", "amsterdam": "paises_bajos",
  "italia": "italia", "italy": "italia", "rome": "italia", "roma": "italia", "milan": "italia", "milán": "italia",
  "suecia": "suecia", "sweden": "suecia", "stockholm": "suecia", "estocolmo": "suecia",
  "suiza": "suiza", "switzerland": "suiza", "zurich": "suiza", "zúrich": "suiza", "ginebra": "suiza",
  "bélgica": "belgica", "belgica": "belgica", "belgium": "belgica", "brussels": "belgica", "bruselas": "belgica",
  "portugal": "portugal", "lisbon": "portugal", "lisboa": "portugal", "porto": "portugal",
  "noruega": "noruega", "norway": "noruega", "oslo": "noruega",
  "dinamarca": "dinamarca", "denmark": "dinamarca", "copenhagen": "dinamarca", "copenhague": "dinamarca",
  "austria": "austria", "vienna": "austria", "viena": "austria",
  "finlandia": "finlandia", "finland": "finlandia", "helsinki": "finlandia",
  "nueva zelanda": "nueva_zelanda", "new zealand": "nueva_zelanda",
  "polonia": "polonia", "poland": "polonia", "warsaw": "polonia", "varsovia": "polonia",
  "canadá": "canada", "canada": "canada", "toronto": "canada", "vancouver": "canada",
  "australia": "australia", "sydney": "australia", "melbourne": "australia",
  "estados unidos": "usa", "usa": "usa", "ee.uu.": "usa", "new york": "usa", "san francisco": "usa",
  "grecia": "grecia", "greece": "grecia", "athens": "grecia", "atenas": "grecia",
  "luxemburgo": "luxemburgo", "luxembourg": "luxemburgo",
};

function getCountryFromLocation(ubicacion: string): string | null {
  if (!ubicacion) return null;
  const lower = ubicacion.toLowerCase();
  for (const [keyword, paisId] of Object.entries(LOCATION_TO_PAIS)) {
    if (lower.includes(keyword)) return paisId;
  }
  return null;
}

const SPAIN_KEYWORDS = ["madrid", "barcelona", "valencia", "sevilla", "zaragoza", "málaga", "bilbao", "españa", "spain", "remote", "remoto", "teletrabajo"];
function isSpainOrRemote(ubicacion: string): boolean {
  const lower = ubicacion.toLowerCase();
  return SPAIN_KEYWORDS.some(k => lower.includes(k));
}

interface Oferta {
  id: string;
  titulo: string;
  empresa: string;
  ubicacion: string;
  salario: string;
  fuente: string;
  match: number;
  url: string;
}

interface Mensaje {
  role: "user" | "gusi";
  text: string;
  /** Miniatura de la foto que mandó la persona (unos 15 KB) y la hora. */
  foto?: string;
  hora?: string;
  action?: string;
  jobs?: Oferta[];
  company?: {
    nombre?: string; emailRrhh?: string; emailContacto?: string;
    emailConfianza?: string;
    telefono?: string; urlWeb?: string; sector?: string;
    googleAddress?: string; googleRating?: number; googleReviews?: number;
    googleMapsUrl?: string;
  };
}

type SugerenciaItem = { Icon: LucideIcon; label: string; desc: string; color: string; msg?: string; href?: string; destacado?: boolean };

const SUGERENCIAS: SugerenciaItem[] = [
  { Icon: Zap,      label: "Enviar CV automático", desc: "A múltiples empresas en segundos", color: "#22c55e", msg: "Quiero enviar mi CV automáticamente a empresas", destacado: true },
  { Icon: Compass,  label: "Buscar trabajo", desc: "Por puesto y ciudad", color: "#3b82f6", msg: "Quiero buscar trabajo, ¿me ayudas?" },
  { Icon: Sparkles, label: "Crear mi CV", desc: "Paso a paso con IA", color: "#f59e0b", msg: "__ENTREVISTA__" },
  { Icon: Mic,      label: "Preparar entrevista", desc: "Simula preguntas reales", color: "#a855f7", msg: "Quiero preparar una entrevista de trabajo" },
  { Icon: Plane,    label: "Emigrar", desc: "Alemania, Irlanda, UK...", color: "#06b6d4", msg: "Quiero emigrar al extranjero, ¿qué opciones tengo?" },
  { Icon: Home,     label: "Au Pair", desc: "Programa de trabajo internacional", color: "#ec4899", msg: "Quiero información sobre el programa Au Pair en el extranjero" },
  { Icon: Image,    label: "Mejorar mi foto", desc: "Prompts IA para foto profesional", color: "#f59e0b", msg: "¿Cómo mejoro mi foto de CV? Dame prompts para ChatGPT" },
  { Icon: Upload,   label: "Subir mi CV", desc: "PDF, Word — lo analizo al instante", color: "#22c55e", msg: "__SUBIR_CV__" },
  { Icon: Pin,      label: "Mi CV", desc: "Ver y editar mi currículum", color: "#3b82f6", href: "/app/curriculum" },
  { Icon: Inbox,    label: "Mis envíos", desc: "Historial de CVs enviados", color: "#a855f7", href: "/app/empresas" },
  { Icon: ChartColumn, label: "Pipeline", desc: "Mis candidaturas activas", color: "#f59e0b", href: "/app/pipeline" },
  { Icon: Gem,      label: "Guardadas", desc: "Ofertas que guardé", color: "#22c55e", href: "/app/guardados" },
];

// El color de cada atajo, como tono del diseño de neón (globals.css, tono-*).
const TONO_DE_COLOR: Record<string, string> = {
  "#22c55e": "verde", "#3b82f6": "azul", "#f59e0b": "ambar", "#a855f7": "morado", "#06b6d4": "cian", "#ec4899": "rosa",
};

function sanitizeGusiHtml(html: string): string {
  return html
    .replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, "")
    .replace(/on\w+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]*)/gi, "")
    .replace(/javascript\s*:/gi, "about:")
    .replace(/<iframe\b[^<]*(?:(?!<\/iframe>)<[^<]*)*<\/iframe>/gi, "");
}

/**
 * La foto, reducida a `ladoMax` píxeles por el lado largo y en JPEG.
 *
 * Si el navegador no sabe dibujarla (un formato raro), se devuelve el original:
 * mejor una foto pesada que ninguna.
 */
async function reducirFoto(file: File, ladoMax: number, calidad: number): Promise<string> {
  const original = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error("Error leyendo imagen"));
    reader.readAsDataURL(file);
  });
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      // createElement y no `new Image()`: en este fichero "Image" es un icono importado.
      const i = document.createElement("img");
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("no se puede dibujar"));
      i.src = original;
    });
    const escala = Math.min(1, ladoMax / Math.max(img.naturalWidth, img.naturalHeight));
    const lienzo = document.createElement("canvas");
    lienzo.width = Math.round(img.naturalWidth * escala);
    lienzo.height = Math.round(img.naturalHeight * escala);
    const ctx = lienzo.getContext("2d");
    if (!ctx) return original;
    ctx.drawImage(img, 0, 0, lienzo.width, lienzo.height);
    return lienzo.toDataURL("image/jpeg", calidad);
  } catch {
    return original;
  }
}

export default function GusiChat({ modoIncrustado }: { modoIncrustado?: boolean } = {}) {
  const [abierto, setAbierto] = useState(!!modoIncrustado);
  const [logueado, setLogueado] = useState<boolean | null>(null);
  const [userId, setUserId] = useState<string>("");
  const [mensajes, setMensajes] = useState<Mensaje[]>([]);
  // Los atajos ocupan sitio fijo en una pantalla que es sobre todo
  // conversacion. Se pueden plegar, y la eleccion se recuerda: quien ya sabe
  // lo que hay no tiene que volver a esquivarlos cada vez que entra.
  const [atajosVisibles, setAtajosVisibles] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem("guzzi-atajos") === "ocultos") setAtajosVisibles(false);
    } catch { /* navegador sin almacenamiento: se quedan visibles */ }
  }, []);
  function alternarAtajos() {
    setAtajosVisibles(v => {
      try { localStorage.setItem("guzzi-atajos", v ? "ocultos" : "visibles"); } catch { /* da igual */ }
      return !v;
    });
  }
  const [authLoading, setAuthLoading] = useState(true);
  // GUZZI FLOTANDO ARRIBA (17 dic 2026): la cabeza que habla, con la
  // presentación grabada para los planes de pago y el saludo para el gratis.
  const [plan, setPlan] = useState<string | null>(null);
  const [verEscenario, setVerEscenario] = useState(false);
  useEffect(() => {
    if (!modoIncrustado || !logueado) return;
    setVerEscenario(!escenarioPlegadoGuardado());
    (async () => {
      try {
        const { data: { session } } = await getSupabaseBrowser().auth.getSession();
        if (!session) return;
        const r = await fetch("/api/usage", { headers: { Authorization: `Bearer ${session.access_token}` } });
        if (r.ok) setPlan(((await r.json()) as { plan?: string }).plan || "free");
      } catch { /* sin plan: se queda el saludo */ }
    })();
  }, [modoIncrustado, logueado]);

  const inicializadoRef = useRef(false);

  // Verificar login — con retry progresivo + listener reactivo de sesión
  useEffect(() => {
    if (inicializadoRef.current) return;
    inicializadoRef.current = true;
    const sb = getSupabaseBrowser();

    // Listener reactivo: cuando la sesión cambie (ej: tras login), recargar
    const { data: { subscription } } = sb.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_IN" || event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
        const uid = session?.user?.id;
        if (uid) {
          setLogueado(true);
          setUserId(uid);
          setAuthLoading(false);
        }
      }
      if (event === "SIGNED_OUT") {
        setLogueado(false);
        setMensajes([{ role: "gusi", text: "¡Hola! Soy Guzzi, tu asistente de empleo de BuscayCurra.\n\n⚠️ **Primero necesitas una cuenta** para que pueda ayudarte.\n\nEs gratis y tarda 30 segundos:\n👉 **Regístrate** o **inicia sesión**" }]);
      }
    });

    // LO NUEVO DESDE LA ÚLTIMA VEZ (19 dic 2026, Michel: «si ha llegado una oferta nueva,
    // que te la mande»). Las ofertas de sus alertas que aún no ha visto: Guzzi se las
    // enseña al abrir el chat y se marcan como leídas en la campanita para no repetirlas.
    async function contarNovedades(cliente: typeof sb) {
      try {
        const { data: { session } } = await cliente.auth.getSession();
        if (!session) return;
        const cabecera = { Authorization: `Bearer ${session.access_token}` };
        const r = await fetch("/api/gusi/novedades", { headers: cabecera });
        if (!r.ok) return;
        const d = await r.json() as { ids?: string[]; jobs?: Oferta[]; puestos?: string[] };
        if (d.jobs?.length) {
          const n = d.jobs.length;
          const de = d.puestos?.length ? ` de **${d.puestos.join(", ").toLowerCase()}**` : " de lo tuyo";
          setMensajes(prev => [...prev, {
            role: "gusi",
            text: `🔔 Mientras no estabas te ha${n === 1 ? "" : "n"} llegado **${n} oferta${n === 1 ? "" : "s"} nueva${n === 1 ? "" : "s"}**${de}. ¿Te mando el CV a alguna?`,
            action: "search_results", jobs: d.jobs,
          }]);
        }
        for (const id of d.ids || []) {
          fetch("/api/notifications", {
            method: "PATCH", headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" }, body: JSON.stringify({ notifId: id }),
          }).catch(() => {});
        }
      } catch { /* sin novedades: el chat sigue igual */ }
    }

    // Check inicial con retry progresivo (3 intentos, delays crecientes)
    async function checkAuth() {
      try {
        let user = null;
        for (let i = 0; i < 3; i++) {
          const { data } = await sb.auth.getUser();
          user = data.user;
          if (user) break;
          if (i < 2) await new Promise(r => setTimeout(r, 500 * (i + 1) * (i + 1)));
        }
        
        setLogueado(!!user);
        setAuthLoading(false);
        if (user?.id) {
          setUserId(user.id);
          const { data: conv } = await sb
            .from("gusi_conversations")
            .select("messages")
            .eq("user_id", user.id)
            // maybeSingle: quien aún no ha hablado con Guzzi no tiene fila, y
            // .single() lo convertía en un error 406 en la consola cada vez.
            .maybeSingle();
          if (conv?.messages && Array.isArray(conv.messages) && conv.messages.length > 0) {
            setMensajes(conv.messages as Mensaje[]);
            // Con conversación ya empezada, Guzzi en su franja: en un móvil pequeño, grande
            // dejaba solo dos dedos para leer. Se abre con un toque.
            if (conv.messages.length > 1) setVerEscenario(false);
          } else {
            setMensajes([{ role: "gusi", text: `¡Hola! Soy Guzzi, tu asistente de empleo.

Dime qué necesitas, o pulsa uno de los atajos de abajo.` }]);
          }
          contarNovedades(sb);
        } else {
          setMensajes([{ role: "gusi", text: "¡Hola! Soy Guzzi, tu asistente de empleo de BuscayCurra.\n\n⚠️ **Primero necesitas una cuenta** para que pueda ayudarte.\n\nEs gratis y tarda 30 segundos:\n👉 **Regístrate** o **inicia sesión**" }]);
        }
      } catch {
        setMensajes([{ role: "gusi", text: "¡Hola! Soy Guzzi. Regístrate primero para que pueda ayudarte." }]);
        setLogueado(false);
        setAuthLoading(false);
      }
    }
    checkAuth();

    return () => { subscription.unsubscribe(); };
  }, [abierto]);

  // Guardar conversación en Supabase cuando cambian los mensajes (debounced)
  const saveTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!userId || mensajes.length <= 1) return;
    if (saveTimeoutRef.current) clearTimeout(saveTimeoutRef.current);
    saveTimeoutRef.current = setTimeout(async () => {
      try {
        const sb = getSupabaseBrowser();
        await sb.from("gusi_conversations").upsert({
          user_id: userId,
          messages: mensajes,
          updated_at: new Date().toISOString(),
        }, { onConflict: "user_id" });
      } catch { /* silencioso */ }
    }, 2000);
  }, [mensajes, userId]);
  const [input, setInput] = useState("");
  // LO QUE SE ESCRIBIÓ ANTES DE ENTRAR (7 nov 2026). Inicio y el buscador
  // abren el chat con ?q=: aquí se deja escrito en la caja, sin mandarlo. Lo
  // manda la persona (y así tampoco se manda otra vez al recargar). Antes el
  // buscador ya enlazaba con ?q= y el texto se perdía.
  // Y con ?foto=1 (el "Probar con una foto" de Automatizaciones) se ilumina el
  // botón de la cámara un rato: el navegador no deja abrirla sin que se toque.
  const [resaltarCamara, setResaltarCamara] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    const foto = params.get("foto") === "1";
    if (!q && !foto) return;
    if (q) setInput(q.slice(0, 500));
    if (foto) {
      setResaltarCamara(true);
      setTimeout(() => setResaltarCamara(false), 12000);
    }
    window.history.replaceState(window.history.state, "", window.location.pathname);
  }, []);
  const [cargando, setCargando] = useState(false);
  // Guzzi ya está escribiendo la respuesta en pantalla: fuera los puntitos.
  const [enDirecto, setEnDirecto] = useState(false);
  const [mostrarSugerencias, setMostrarSugerencias] = useState(true);
  const [modoEntrevista, setModoEntrevista] = useState(false);
  const [pulso, setPulso] = useState(true);
  const [notif, setNotif] = useState(false);
  const [enviandoATodas, setEnviandoATodas] = useState(false);
  const [sendTarget, setSendTarget] = useState<{ empresa: string; titulo: string; url: string; ubicacion?: string; email?: string; emailConfianza?: string } | null>(null);
  const [sessionToken, setSessionToken] = useState("");
  // LO QUE HACE GUZZI, CON SU MOVIMIENTO (18 dic 2026, Michel: «si está enviando
  // currículum o lo que sea, hace un movimiento distinto»). Piensa y busca con la
  // bola de cristal, escribe en el portátil y, cuando algo sale bien (CV enviado,
  // leído o terminado), lo celebra una vez con la capa (el vídeo dura 5 s). El
  // envío en sí se ve en el panel de envío (ChatSendPanel), que tapa el chat.
  const [festejo, setFestejo] = useState(false);
  const festejar = () => { setFestejo(true); setTimeout(() => setFestejo(false), 5000); };
  const tareaGuzzi: TareaGuzzi | null =
    enDirecto ? { estado: "working", texto: "Te escribo…" }
    : cargando ? { estado: "making", texto: "Estoy en ello…" }
    : festejo ? { estado: "celebrating", texto: "¡Hecho!" }
    : null;
  const scrollRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const imageRef = useRef<HTMLInputElement>(null);
  const router = useRouter();

  // AL ÚLTIMO MENSAJE. Desde el 18 dic 2026 /app/gusi tiene alto fijo y lo que
  // se desplaza es solo la caja de mensajes, nunca la ventana: si se movía la
  // ventana, la cabecera con Llamar y Nueva se iba por arriba. Las fotos cargan
  // después de pintarse el mensaje y empujan la respuesta: se vuelve a bajar entonces.
  const bajarAlFinal = useCallback(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, []);

  useEffect(() => { bajarAlFinal(); }, [mensajes, cargando, bajarAlFinal]);
  // La caja cambia de alto (Guzzi se pliega o se abre, salen los atajos o el teclado):
  // se sigue viendo lo último. Sin esto, el último mensaje se quedaba cortado abajo.
  useEffect(() => {
    const caja = scrollRef.current;
    if (!caja || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => bajarAlFinal());
    ro.observe(caja);
    return () => ro.disconnect();
  }, [abierto, bajarAlFinal]);

  useEffect(() => {
    const caja = scrollRef.current;
    if (!caja) return;
    // "load" no sube por el árbol: se escucha en la fase de captura.
    const alCargar = (e: Event) => { if ((e.target as HTMLElement)?.tagName === "IMG") bajarAlFinal(); };
    caja.addEventListener("load", alCargar, true);
    return () => caja.removeEventListener("load", alCargar, true);
  }, [bajarAlFinal, abierto]);

  useEffect(() => {
    const t = setTimeout(() => setPulso(false), 6000);
    return () => clearTimeout(t);
  }, []);

  const addMsg = (role: "user" | "gusi", text: string, action?: string, company?: Mensaje["company"], jobs?: Oferta[]) => {
    setMensajes(prev => [...prev, { role, text, action, company, jobs }]);
  };

  // Llamar a Guzzi (18 dic 2026): lo hablado y las ofertas se van escribiendo en el chat
  // mientras se habla, como en la voz de Meta AI.
  const llamada = usarLlamadaGuzzi({
    logueado: !!logueado,
    alConectar: () => addMsg("gusi", "**Llamada con Guzzi**: lo que hablemos se va escribiendo aquí."),
    alTurno: (t) => addMsg(t.quien === "tu" ? "user" : "gusi", t.texto),
    alOfertas: (ofertas) => setMensajes(prev => [...prev, { role: "gusi", text: "Ofertas de la llamada:", jobs: ofertas }]),
    alAcabar: ({ segundos }) => { if (segundos > 0) addMsg("gusi", `**Llamada terminada** · ${reloj(segundos)}`); },
    alNoPoder: (texto, ventajas) => addMsg("gusi", texto, ventajas ? `ventajas_esencial:${ventajas}` : undefined),
  });
  // Si la llamada se corta o no se puede hacer, el porqué queda escrito en el chat.
  const avisoLlamada = useRef("");
  useEffect(() => {
    if (llamada.estado === "parado" && llamada.aviso && llamada.aviso !== avisoLlamada.current) addMsg("gusi", llamada.aviso);
    avisoLlamada.current = llamada.aviso;
  }, [llamada.estado, llamada.aviso]);

  const enviar = async (texto: string) => {
    if (!texto.trim() || cargando) return;

    // Acción especial: subir CV
    if (texto === "__SUBIR_CV__") {
      addMsg("user", "Quiero subir mi CV");
      addMsg("gusi", "¡Perfecto! Tienes dos opciones:\n\n1. **Aquí abajo** → Pulsa el clip 📎 para subir tu PDF\n2. **En Perfil** → Ve a 👤 Perfil → Mi CV\n\n¿Tienes tu CV en PDF? ¡Súbelo y yo me encargo del resto!", "upload_hint");
      setMostrarSugerencias(false);
      return;
    }

    // Acción especial: entrevista
    if (texto === "__ENTREVISTA__") {
      setModoEntrevista(true);
      setMostrarSugerencias(false);
      addMsg("user", "Quiero crear mi CV paso a paso");
      addMsg("gusi", "¡Genial! Vamos a crear un CV increíble juntos. Yo pregunto, tú respondes. ¡Será rápido!\n\n👉 Empecemos: **¿Cuál es tu nombre completo?**");
      return;
    }

    setMostrarSugerencias(false);
    // Se habla: Guzzi se hace pequeño y deja sitio a la conversación.
    setVerEscenario(false);
    const nuevosMensajes = [...mensajes, { role: "user" as const, text: texto }];
    setMensajes(nuevosMensajes);
    setInput("");
    setCargando(true);

    try {
      // Incluir el token de sesión en el header para que Guzzi funcione también
      // en la app nativa de iOS (WebView de Capacitor), donde las cookies pueden
      // no viajar a las API routes. En web las cookies ya funcionan; esto solo suma robustez.
      const { getSupabaseBrowser } = await import("@/lib/supabase-browser");
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      const res = await fetch("/api/gusi/chat", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(session ? { Authorization: `Bearer ${session.access_token}` } : {}),
        },
        body: JSON.stringify({
          message: texto,
          history: nuevosMensajes.slice(-12).map((m) => ({ ...m, foto: undefined })),
          mode: modoEntrevista ? "entrevista" : "chat",
          userId: userId || undefined,
          // Dónde está la persona: sin esto Guzzi buscaba siempre en España.
          pais: dondeEstoy() || undefined,
          // Las respuestas de la IA llegan según se escriben (8 dic 2026).
          stream: true,
        }),
      });

      // EN DIRECTO: una línea JSON por trozo ({"d"}) y al final {"fin", "reply"}
      // con la respuesta pulida, que sustituye a lo escrito. Las búsquedas,
      // envíos y demás siguen llegando en un JSON normal, más abajo.
      if (res.ok && res.headers.get("content-type")?.includes("ndjson")) {
        let escrito = "";
        let final = "";
        let pintado = false;
        const pintar = (texto: string) => {
          if (!pintado) {
            pintado = true;
            setEnDirecto(true);
            setMensajes(prev => [...prev, { role: "gusi", text: texto }]);
          } else {
            setMensajes(prev => [...prev.slice(0, -1), { ...prev[prev.length - 1], text: texto }]);
          }
        };
        const leerLinea = (linea: string) => {
          if (!linea.trim()) return;
          try {
            const ev = JSON.parse(linea) as { d?: string; fin?: boolean; reply?: string };
            if (ev.d) { escrito += ev.d; pintar(escrito); }
            if (ev.fin && ev.reply) final = ev.reply;
          } catch { /* línea cortada: no pasa */ }
        };
        if (res.body) {
          const lector = res.body.getReader();
          const dec = new TextDecoder();
          let resto = "";
          for (;;) {
            const { done, value } = await lector.read();
            if (done) break;
            resto += dec.decode(value, { stream: true });
            let i: number;
            while ((i = resto.indexOf("\n")) >= 0) {
              leerLinea(resto.slice(0, i));
              resto = resto.slice(i + 1);
            }
          }
          leerLinea(resto);
        } else {
          (await res.text()).split("\n").forEach(leerLinea);
        }
        const queda = final || escrito || "¡Ups! No entendí la respuesta. ¿Pruebas de nuevo?";
        if (pintado) pintar(queda);
        else addMsg("gusi", queda);
        setEnDirecto(false);
        setCargando(false);
        return;
      }

      const data = await res.json().catch(() => null);
      if (!data) {
        addMsg("gusi", res.ok ? "¡Ups! Respuesta inesperada. Inténtalo de nuevo." : `Error del servidor (${res.status}). Recarga la página o inténtalo más tarde.`);
      } else if (data.error && data.ventajas) {
        // Tope del plan gratis: las ventajas de Esencial, no solo «ve a planes».
        addMsg("gusi", data.aviso || data.error, `ventajas_esencial:${data.ventajas}`);
      } else if (data.error) {
        addMsg("gusi", data.error);
      } else if (data.reply) {
        setMensajes(prev => [...prev, { role: "gusi", text: data.reply, action: data.action, jobs: data.jobs, company: data.company }]);
        if (data.action === "cv_complete") festejar();
      } else {
        addMsg("gusi", "¡Ups! No entendí la respuesta. ¿Pruebas de nuevo?");
      }
    } catch {
      addMsg("gusi", "Sin conexión. Comprueba tu internet o recarga la página.");
    }
    setEnDirecto(false);
    setCargando(false);
  };

  const handleFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    // EL IPHONE NO SIEMPRE DICE QUE ES UN PDF.
    //
    // Cuando el fichero se elige desde Archivos o iCloud Drive, iOS entrega
    // `file.type` VACÍO. Comparar contra "application/pdf" a secas rechazaba
    // el currículum antes de subirlo, así que el usuario de iPhone veía "Solo
    // se aceptan archivos PDF" con un PDF perfectamente válido en la mano, y
    // no llegaba ni a la parte que lee los datos.
    //
    // Se acepta por tipo O por extensión: basta con que una de las dos cosas
    // diga que es un PDF.
    const esPDF = file.type === "application/pdf"
      || file.type === "application/x-pdf"
      || /.pdf$/i.test(file.name);
    if (!esPDF) {
      addMsg("gusi", "⚠️ Solo acepto PDFs. Por favor, selecciona un archivo .pdf");
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      addMsg("gusi", "⚠️ El archivo es muy grande (máx 5MB). Intenta comprimir el PDF.");
      return;
    }

    addMsg("user", `Subiendo: ${file.name}`);
    setCargando(true);

    try {
      // Get auth token
      const { getSupabaseBrowser } = await import("@/lib/supabase-browser");
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      if (!session) {
        addMsg("gusi", "⚠️ Necesitas estar logueado. Ve a iniciar sesión primero.");
        setCargando(false);
        return;
      }

      // 1. Subir PDF a storage
      const uploadData = new FormData();
      uploadData.append("cv", file);

      const res = await fetch("/api/cv/subir", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: uploadData,
      });

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        addMsg("gusi", `⚠️ ${(data as {error?: string}).error || "No pude subir el CV. Inténtalo de nuevo."}`);
        setCargando(false);
        return;
      }

      // 2. Extraer datos con IA
      addMsg("gusi", "Leyendo tu CV con IA... un momento");
      const extractData = new FormData();
      extractData.append("file", file);
      // Sin esta cabecera el endpoint responde 401 y Guzzi acababa diciendo
      // "✅ ¡CV subido!" sin haber leído una sola línea del currículum.
      const extractRes = await fetch("/api/cv/extraer", {
        method: "POST",
        headers: { Authorization: `Bearer ${session.access_token}` },
        body: extractData,
      });

      if (extractRes.ok) {
        const parsed = await extractRes.json();
        if (parsed.fuente && parsed.nombre) {
          // Guzzi extraía los datos y los ENSEÑABA en el chat, pero nunca los
          // guardaba: decía "los campos se han rellenado en la página de CV"
          // y esa página, al no encontrar nada guardado, solo rellenaba el
          // email (por defecto al del login). El resto se quedaba vacío.
          let aptStr = "";
          if (Array.isArray(parsed.aptitudes)) aptStr = parsed.aptitudes.join(", ");
          else if (typeof parsed.aptitudes === "string") aptStr = parsed.aptitudes;

          let idiomaStr = "";
          if (Array.isArray(parsed.idiomas)) {
            idiomaStr = parsed.idiomas.map((i: { nombre: string; nivel: number } | string) =>
              typeof i === "string" ? i : `${i.nombre}:${i.nivel}`
            ).join(", ");
          } else if (typeof parsed.idiomas === "string") idiomaStr = parsed.idiomas;

          const normExp = (parsed.experiencia || []).map((e: { fechas?: string; puesto?: string; empresa?: string; ubicacion?: string; descripcion?: string | string[] }) => ({
            fechas: e.fechas || "",
            puesto: e.puesto || "",
            empresa: e.empresa || "",
            ubicacion: e.ubicacion || "",
            descripcion: Array.isArray(e.descripcion) ? e.descripcion.join("\n") : (e.descripcion || ""),
          }));

          const normEdu = (parsed.formacion || []).map((f: { titulo?: string; centro?: string; ubicacion?: string }) => ({
            titulo: f.titulo || "",
            centro: f.centro || "",
            ubicacion: f.ubicacion || "",
          }));

          const cvData = {
            nombre: parsed.nombre || "",
            apellidos: parsed.apellidos || "",
            subtitulo: parsed.subtitulo || "",
            telefono: parsed.telefono || "",
            email: parsed.email || "",
            ciudad: parsed.ciudad || "",
            perfilProfesional: parsed.perfilProfesional || "",
            aptitudes: aptStr,
            idiomas: idiomaStr,
            experiencia: normExp,
            formacion: normEdu,
          };

          const guardarRes = await fetch("/api/gusi/cv", {
            method: "POST",
            headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
            body: JSON.stringify({ userId: session.user.id, cvData, cvText: JSON.stringify(cvData) }),
          });

          const exp = (parsed.experiencia || []).slice(0, 3);
          const expText = exp.map((e: {puesto?: string; empresa?: string}) => `  • ${e.puesto || "?"} en ${e.empresa || "?"}`).join("\n");
          if (guardarRes.ok) {
            festejar();
            addMsg("gusi", `✅ **¡CV subido y analizado!** 🎉\n\n👤 **${parsed.nombre} ${parsed.apellidos || ""}**\n📞 ${parsed.telefono || "Sin teléfono"}\n📧 ${parsed.email || "Sin email"}\n📍 ${parsed.ciudad || "Sin ciudad"}\n${expText ? `\n💼 Experiencia:\n${expText}` : ""}\n\n✨ **Los campos se han rellenado** en la página de CV.\n\n¿Qué hacemos ahora?\n📧 **Enviar CV automáticamente**\n🔍 Buscar ofertas que encajen\n✨ Mejorar el CV con IA`);
          } else {
            addMsg("gusi", `📄 **¡Te leí el CV!** 🎉\n\n👤 **${parsed.nombre} ${parsed.apellidos || ""}**\n📞 ${parsed.telefono || "Sin teléfono"}\n📧 ${parsed.email || "Sin email"}\n📍 ${parsed.ciudad || "Sin ciudad"}\n\n⚠️ No pude guardar estos datos en tu perfil. Ve a 📄 **Currículum** y súbelo ahí directamente para que se rellene.`);
          }
        } else {
          addMsg("gusi", "✅ **¡CV subido!** 🎉\n\nNo pude leer todos los datos automáticamente, pero tu PDF está guardado.\n\nVe a 📄 **Currículum** para rellenar los campos manualmente o mejorarlos con IA.");
        }
      } else {
        addMsg("gusi", "✅ **¡CV subido!** 🎉\n\nAhora puedo:\n📧 **Enviar tu CV automáticamente** a empresas\n🔍 Buscar ofertas que encajen contigo\n\n¿Empezamos a buscar trabajo? 🚀");
      }
    } catch {
      addMsg("gusi", "⚠️ Error al subir. Comprueba tu conexión.");
    }
    setCargando(false);
  };

  // ── Subir imagen (foto de cartel/tienda) → OCR + Google Places ──
  const handleImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";

    if (!file.type.startsWith("image/")) {
      addMsg("gusi", "⚠️ Solo acepto imágenes (JPG, PNG, WebP).");
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      addMsg("gusi", "⚠️ La imagen es muy grande (máx 10MB).");
      return;
    }

    // La foto se ve en el chat, con la hora, como en WhatsApp (16 oct 2026).
    // Antes solo salía "Analizando imagen..." y no se sabía qué foto era.
    // Miniatura pequeña: se guarda con la conversación y no debe engordarla.
    const miniatura = await reducirFoto(file, 360, 0.6).catch(() => "");
    const hora = new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
    setMensajes(prev => [...prev, { role: "user", text: "📷 Foto", foto: miniatura.startsWith("data:image/jpeg") && miniatura.length < 200000 ? miniatura : undefined, hora }]);
    setCargando(true);

    try {
      // Reducir la foto antes de mandarla. Una foto de móvil pesa 3-5 MB y el
      // reconocimiento tardaba cerca de su límite de tiempo; a 1280 px se lee
      // igual de bien, sube en un momento y cuesta menos. Además sale siempre en
      // JPEG, que es lo que espera el servidor (las de iPhone pueden venir en
      // HEIC). Si el navegador no puede dibujarla, se manda tal cual.
      // 1024 y no 1280 (3 nov 2026): el modelo deja una foto de móvil en 1024x768
      // antes de leerla, así que lee lo mismo y se sube un tercio menos.
      const base64 = await reducirFoto(file, 1024, 0.82);

      // Capturar ubicación GPS (si el usuario lo permite), CON UN TOPE DE VERDAD.
      // En iPhone el `timeout` de getCurrentPosition no corre mientras el aviso
      // de permiso está en pantalla o el GPS no responde: la foto se quedaba
      // esperando para siempre y nunca llegaba al servidor (16 oct 2026). A los
      // 4 segundos se sigue sin ubicación; la búsqueda solo es menos precisa.
      let lat: number | undefined;
      let lng: number | undefined;
      const pos = await Promise.race([
        new Promise<GeolocationPosition | null>((resolve) => {
          if (!navigator.geolocation) return resolve(null);
          try {
            navigator.geolocation.getCurrentPosition(resolve, () => resolve(null), {
              enableHighAccuracy: false,
              timeout: 4000,
              maximumAge: 300000,
            });
          } catch { resolve(null); }
        }),
        new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000)),
      ]);
      if (pos) {
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      }

      // La sesión también en la cabecera: con las cookies suele bastar, pero en
      // la app nativa no siempre viajan, y sin sesión el servidor responde 401.
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      // Y un tiempo máximo para la respuesta: sin él, si algo se atascaba, el
      // chat se quedaba "pensando" sin decir nada.
      const corte = new AbortController();
      const reloj = setTimeout(() => corte.abort(), 50000);
      let res: Response;
      try {
        res = await fetch("/api/gusi/analyze-image", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            ...(session?.access_token ? { Authorization: `Bearer ${session.access_token}` } : {}),
          },
          body: JSON.stringify({ imageBase64: base64, userId, lat, lng }),
          signal: corte.signal,
        });
      } finally {
        clearTimeout(reloj);
      }

      const data = await res.json().catch(() => ({} as { reply?: string; error?: string; action?: string; company?: unknown; jobs?: Oferta[] }));
      if (data.reply) {
        // La empresa viaja con el mensaje: sin ella la tarjeta de "Enviar mi CV"
        // no se pintaba nunca después de una foto.
        // Y las ofertas de cerca, con su botón de "Enviar CV" (16 oct 2026).
        addMsg("gusi", data.reply, data.action, data.company, data.jobs);
      } else {
        addMsg("gusi", data.error || "No pude analizar la imagen. Prueba de nuevo.");
      }
    } catch (e) {
      addMsg("gusi", (e as Error)?.name === "AbortError"
        ? "⏱️ La foto está tardando demasiado. Prueba otra vez, más cerca del cartel, o escríbeme el nombre del negocio y la ciudad."
        : "⚠️ Error al analizar la imagen. ¿Tienes conexión?");
    }
    setCargando(false);
  };

  const enviarATodas = async (todas: Oferta[]) => {
    // Las de portales (Domestiko...) no se mandan por correo: se solicitan en su web.
    const jobs = todas.filter(j => !esOfertaDePortal({ empresa: j.empresa }));
    if (enviandoATodas || !jobs.length) return;
    setEnviandoATodas(true);
    addMsg("user", `Enviar mi CV a ${jobs.length} empresa${jobs.length > 1 ? "s" : ""}`);
    setMostrarSugerencias(false);

    const { data: { session } } = await getSupabaseBrowser().auth.getSession();
    if (!session) {
      addMsg("gusi", "⚠️ Necesitas iniciar sesión para enviar CVs.");
      setEnviandoATodas(false);
      return;
    }

    addMsg("gusi", `Preparando envíos a ${jobs.length} empresa${jobs.length > 1 ? "s" : ""}...`);

    let enviados = 0;
    let errores = 0;
    const errList: string[] = [];

    for (const job of jobs) {
      let emailDestino = "";
      let confianzaDestino: string | undefined;

      try {
        const exRes = await fetch("/api/company/extract", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: job.empresa, city: ciudadParaBuscarEmpresa(job.ubicacion), deOferta: true }),
        });
        if (exRes.ok) {
          const exData = await exRes.json();
          const primera = (exData.empresas as { emailRrhh?: string; emailConfianza?: string }[])?.[0];
          if (primera?.emailRrhh) {
            emailDestino = primera.emailRrhh;
            confianzaDestino = primera.emailConfianza;
          }
        }
      } catch { /* ignorar */ }

      if (!emailDestino) {
        // No hay email real — NO inventar emails falsos
        errores++;
        errList.push(`Sin email para ${job.empresa}`);
        continue;
      }
      if (!(await confirmarEnvioADireccion({ email: emailDestino, empresa: job.empresa, confianza: confianzaDestino }))) {
        errores++;
        errList.push(`No enviado a ${job.empresa}: lo cancelaste`);
        continue;
      }

      try {
        const res = await fetch("/api/cv-sender/send", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${session.access_token}`,
          },
          body: JSON.stringify({
            companyName: job.empresa,
            companyEmail: emailDestino,
            jobTitle: job.titulo,
            companyUrl: job.url,
          }),
        });

        if (res.ok) {
          enviados++;
        } else {
          errores++;
          const d = await res.json().catch(() => ({})) as { error?: string };
          if (d.error) errList.push(d.error);
        }
      } catch {
        errores++;
      }
    }

    const msg = enviados > 0
      ? `✅ ${enviados} CV${enviados > 1 ? "s programados" : " programado"}.\n${errores > 0 ? `⚠️ ${errores} no pudieron procesarse.\n` : ""}Puedes ver el estado en **Mis envíos**.`
      : `⚠️ No se pudo programar ningún envío. ${errList[0] || "Verifica que tienes un CV subido en tu perfil."}`;

    addMsg("gusi", msg);
    setEnviandoATodas(false);
    router.push("/app/envios");
  };

  const enviarCVAEmpresa = async (company: NonNullable<Mensaje["company"]>) => {
    if (enviandoATodas || !company.nombre) return;
    setEnviandoATodas(true);
    setMostrarSugerencias(false);

    const { data: { session } } = await getSupabaseBrowser().auth.getSession();
    if (!session) {
      addMsg("gusi", "⚠️ Necesitas iniciar sesión para enviar CVs.");
      setEnviandoATodas(false);
      return;
    }

    const email = company.emailRrhh || company.emailContacto || "";
    if (!email) {
      addMsg("gusi", `⚠️ No tengo un email para **${company.nombre}**. Prueba con el nombre completo de la empresa o busca una oferta activa en el buscador.`);
      setEnviandoATodas(false);
      return;
    }

    const confianza = company.emailRrhh ? company.emailConfianza : undefined;
    if (!(await confirmarEnvioADireccion({ email, empresa: company.nombre, confianza }))) {
      setEnviandoATodas(false);
      return;
    }

    addMsg("user", `Enviar mi CV a ${company.nombre}`);
    addMsg("gusi", `📧 Enviando tu CV a **${company.nombre}** (${email})...`);

    try {
      const res = await fetch("/api/cv-sender/send", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          companyName: company.nombre,
          companyEmail: email,
          companyUrl: company.urlWeb || "",
          jobTitle: `Candidatura a ${company.nombre}${company.sector ? ` (${company.sector})` : ""}`,
        }),
      });

      if (res.ok) {
        addMsg("gusi", `✅ **¡CV enviado a ${company.nombre}!**\n\n📧 Email: ${email}${company.telefono ? `\n📞 Teléfono: ${company.telefono}` : ""}${company.googleAddress ? `\n📍 Dirección: ${company.googleAddress}` : ""}\n\nPuedes ver el estado en **Mis envíos**. ¡Suerte! 🍀`);
      } else {
        const err = await res.json().catch(() => ({})) as { error?: string };
        addMsg("gusi", `⚠️ ${err.error || "No se pudo enviar el CV. Revisa que tengas un CV subido."}`);
      }
    } catch {
      addMsg("gusi", "⚠️ Error de conexión al enviar el CV.");
    }
    setEnviandoATodas(false);
  };

  const limpiar = async () => {
    setMensajes([{ role: "gusi", text: "¡Nueva conversación! ¿En qué te ayudo hoy?" }]);
    setModoEntrevista(false);
    setMostrarSugerencias(true);
    // Limpiar también en Supabase
    if (userId) {
      try {
        await getSupabaseBrowser().from("gusi_conversations").delete().eq("user_id", userId);
      } catch { /* ok */ }
    }
  };

  // LA CONVERSACIÓN SOLO SE REPINTA SI CAMBIA (18 dic 2026). Durante una llamada el subtítulo,
  // el reloj y «te oigo» cambian varias veces por segundo; repintar todos los mensajes cada vez
  // atascaba los móviles con conversaciones largas y la voz de Guzzi salía a trozos.
  const listaMensajes = useMemo(() => mensajes.map((m, i) => (
              <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"} gap-2.5`}>
                {m.role === "gusi" && (
                  <div className="shrink-0 mt-0.5">
                    <GuzziAvatar size={28} />
                  </div>
                )}
                <div className="max-w-[80%] space-y-2">
                  {m.foto && (
                    <figure className="ml-auto w-fit">
                      {/* eslint-disable-next-line @next/next/no-img-element -- miniatura en data URL, no hay nada que optimizar */}
                      <img src={m.foto} alt="Foto que has mandado" className="block rounded-2xl max-w-[220px] max-h-[260px] object-cover"
                        style={{ border: "2px solid #22c55e" }} />
                      {m.hora && <figcaption className="text-[10px] text-right mt-1" style={{ color: "#64748b" }}>{m.hora}</figcaption>}
                    </figure>
                  )}
                  <div
                    className="px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap break-words overflow-hidden"
                    style={{
                      background: m.role === "user" ? "#22c55e" : "#1e212b",
                      color: m.role === "user" ? "#0a1208" : "#e2e8f0",
                      borderRadius: m.role === "user" ? "18px 18px 4px 18px" : "4px 18px 18px 18px",
                      border: m.role === "gusi" ? "1px solid #2d3142" : "none",
                      fontWeight: m.role === "user" ? 500 : 400,
                    }}
                    dangerouslySetInnerHTML={{ __html: sanitizeGusiHtml(formatGusiText(m.text)) }}
                  />
                  {/* Tope del plan gratis: lo que gana con Esencial */}
                  {m.action?.startsWith("ventajas_esencial:") && i === mensajes.length - 1 && (
                    <VentajasEsencial motivo={m.action.split(":")[1] as MotivoLimite} />
                  )}
                  {/* Acción: CV completo */}
                  {m.action === "cv_complete" && (
                    <button onClick={() => router.push("/app/curriculum")}
                      className="w-full py-2.5 rounded-xl text-sm font-semibold transition hover:opacity-90"
                      style={{ background: "#3b82f6", color: "white" }}>Ver mi CV generado →
                    </button>
                  )}
                  {/* Acción: Ofertas */}
                  {m.jobs && m.jobs.length > 0 && (
                    <div className="space-y-2">
                      {m.jobs.map((job) => {
                        const matchColor = job.match >= 80 ? "#22c55e" : job.match >= 60 ? "#f59e0b" : "#94a3b8";
                        const paisId = getCountryFromLocation(job.ubicacion);
                        const enEspana = isSpainOrRemote(job.ubicacion);
                        const locationHref = paisId
                          ? `/app/emigrar?pais=${paisId}`
                          : enEspana ? `/app/buscar?q=${encodeURIComponent(job.titulo)}` : null;
                        return (
                          <div key={job.id} className="rounded-xl p-3 transition hover:border-[#3d4258]"
                            style={{ background: "#161922", border: "1px solid #2d3142" }}>
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1">
                                <p className="text-[13px] font-semibold truncate" style={{ color: "#f1f5f9" }}>{job.titulo}</p>
                                <p className="text-[11px] mt-0.5" style={{ color: "#64748b" }}>
                                  {job.empresa}
                                  {locationHref ? (
                                    <button onClick={() => router.push(locationHref)}
                                      className="ml-1 hover:underline" style={{ color: "#94a3b8" }}>
                                      · 📍 {job.ubicacion}
                                    </button>
                                  ) : (
                                    <span> · 📍 {job.ubicacion}</span>
                                  )}
                                </p>
                                {job.salario && job.salario !== "Ver en oferta" && (
                                  <p className="text-[11px] font-semibold mt-1" style={{ color: "#22c55e" }}>{job.salario}</p>
                                )}
                              </div>
                              {esOfertaDePortal({ empresa: job.empresa }) ? (
                              <a href={job.url} target="_blank" rel="noopener noreferrer"
                                className="px-3 py-1.5 rounded-lg text-[11px] font-semibold transition hover:opacity-90 shrink-0"
                                style={{ background: "#22c55e", color: "#0a1208" }}>
                                Inscribirme en la oferta
                              </a>
                              ) : (
                              <button
                                onClick={async () => {
                                  const { data: { session } } = await getSupabaseBrowser().auth.getSession();
                                  setSessionToken(session?.access_token || "");
                                  setSendTarget({ empresa: job.empresa, titulo: job.titulo, url: job.url, ubicacion: job.ubicacion });
                                }}
                                className="px-3 py-1.5 rounded-lg text-[11px] font-semibold transition hover:opacity-90 shrink-0"
                                style={{ background: "#22c55e", color: "#0a1208" }}>
                                Enviar CV
                              </button>
                              )}
                            </div>
                            {job.match > 0 && (
                              <div className="mt-2 flex items-center gap-2">
                                <div className="flex-1 h-1 rounded-full" style={{ background: "#252836" }}>
                                  <div className="h-full rounded-full transition-all" style={{ width: `${job.match}%`, background: matchColor }} />
                                </div>
                                <span className="text-[10px] font-semibold" style={{ color: matchColor }}>{job.match}%</span>
                              </div>
                            )}
                          </div>
                        );
                      })}
                      <button
                        onClick={async () => {
                          const first = m.jobs!.find(j => !esOfertaDePortal({ empresa: j.empresa })) ?? m.jobs![0];
                          const { data: { session } } = await getSupabaseBrowser().auth.getSession();
                          setSessionToken(session?.access_token || "");
                          setSendTarget({ empresa: first.empresa, titulo: first.titulo, url: first.url, ubicacion: first.ubicacion });
                        }}
                        className="w-full py-2 rounded-xl text-sm font-semibold transition hover:opacity-90"
                        style={{ background: "#1e212b", border: "1px solid #2d3142", color: "#22c55e" }}>
                        ✍️ Enviar CV con preview →
                      </button>
                    </div>
                  )}
                  {/* Acción: Enviar CV a empresa (Google Places) */}
                  {m.action === "company_info" && m.company && (
                    <div className="space-y-2">
                      <div className="rounded-xl p-3" style={{ background: "#161922", border: "1px solid #2d3142" }}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold" style={{ color: "#f1f5f9" }}>{m.company.nombre || "Empresa"}
                            </p>
                            {m.company.sector && (
                              <p className="text-[11px] mt-0.5" style={{ color: "#64748b" }}>
                                📂 {m.company.sector}
                              </p>
                            )}
                            {m.company.googleRating && (
                              <p className="text-[11px]" style={{ color: "#f59e0b" }}>{m.company.googleRating}/5 ({m.company.googleReviews || "?"} reseñas)
                              </p>
                            )}
                            {m.company.emailRrhh && (
                              <p className="text-[11px] mt-0.5" style={{ color: "#22c55e" }}>
                                📧 {m.company.emailRrhh}
                              </p>
                            )}
                            {m.company.telefono && (
                              <p className="text-[11px]" style={{ color: "#94a3b8" }}>
                                📞 {m.company.telefono}
                              </p>
                            )}
                          </div>
                          <button
                            onClick={async () => {
                              const { data: { session } } = await getSupabaseBrowser().auth.getSession();
                              setSessionToken(session?.access_token || "");
                              setSendTarget({ empresa: m.company!.nombre || "", titulo: "", url: m.company!.urlWeb || "", email: m.company!.emailRrhh || "", emailConfianza: m.company!.emailConfianza });
                            }}
                            disabled={enviandoATodas}
                            className="px-4 py-2 rounded-lg text-[12px] font-semibold transition hover:opacity-90 disabled:opacity-50 shrink-0"
                            style={{ background: "#22c55e", color: "#0a1208" }}>
                            📧 Enviar mi CV
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
  )), [mensajes, enviandoATodas, plan, router]);

  return (
    <>
      {/* ── Panel principal ─────────────────────────────────────── */}
      {abierto && (
        <div
          className={modoIncrustado
            ? "flex flex-col h-full min-w-0 overflow-clip"
            : "fixed z-[9998] flex flex-col overflow-hidden"
          }
          style={modoIncrustado ? {
            background: "#0f1117",
          } : {
            bottom: "5rem", right: "1rem", left: "1rem",
            maxWidth: "440px", marginLeft: "auto",
            height: "min(72vh, 580px)",
            background: "#0f1117",
            borderRadius: "1rem",
            border: "1px solid #2d3142",
            boxShadow: "0 12px 40px rgba(0,0,0,0.7)",
          }}
        >
          {/* ── Header ── */}
          <div className="px-4 py-3 flex items-center justify-between shrink-0"
            style={{ background: "#111827", borderBottom: "1px solid #1e212b" }}>
            <div className="flex items-center gap-2.5">
              <div>
                <div className="flex items-center gap-2">
                  <span className="font-semibold text-sm" style={{ color: "#f1f5f9" }}>Guzzi</span>
                  {modoEntrevista && (
                    <span className="text-[9px] font-semibold px-1.5 py-0.5 rounded-md"
                      style={{ background: "rgba(245,158,11,0.12)", color: "#f59e0b", border: "1px solid rgba(245,158,11,0.2)" }}>
                      MODO CV
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1 mt-0.5">
                  <div className="w-1.5 h-1.5 rounded-full" style={{ background: "#22c55e" }} />
                  <span className="text-[10px]" style={{ color: "#64748b" }}>Asistente de empleo IA</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-1">
              {logueado && llamada.info.activo && (
                <button onClick={llamada.llamar} aria-label="Llamar a Guzzi" title="Llamar a Guzzi y hablar con él"
                  className="h-8 px-3 rounded-full flex items-center gap-1.5 text-xs font-bold transition hover:brightness-110"
                  style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635)", color: "#0b1406" }}>
                  <Phone className="w-4 h-4" aria-hidden="true" />Llamar
                </button>
              )}
              <button onClick={limpiar} title="Nueva conversación"
                className="px-2.5 py-1 rounded-lg text-[11px] font-medium transition hover:opacity-80"
                style={{ background: "#1e212b", color: "#64748b", border: "1px solid #2d3142" }}>
                Nueva
              </button>
              {!modoIncrustado && (
                <button onClick={() => setAbierto(false)} aria-label="Cerrar chat"
                  className="w-7 h-7 rounded-lg flex items-center justify-center transition hover:opacity-80"
                  style={{ background: "#1e212b", color: "#64748b", border: "1px solid #2d3142" }}>
                  ✕
                </button>
              )}
            </div>
          </div>

          {/* Guzzi se queda siempre en el chat: grande al entrar y, al hablar, en una franja haciendo lo que hace. */}
          {modoIncrustado && logueado && (
            <EscenarioGuzzi dePago={!!plan && plan !== "free"} plegado={!verEscenario} tarea={tareaGuzzi}
              alPlegar={() => setVerEscenario(false)} alAbrir={() => setVerEscenario(true)} />
          )}

          {/* ── Área de mensajes ── */}
          <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-4 space-y-4"
            role="log" aria-live="polite"
            style={{ background: "#0f1117" }}>
            {listaMensajes}
            <PreguntaAvisos logueado={!!logueado} />
            {/* Typing indicator */}
            {cargando && !enDirecto && (
              <div className="flex justify-start gap-2.5">
                <GuzziAvatar size={28} />
                <div className="px-4 py-3 rounded-[4px_18px_18px_18px]"
                  style={{ background: "#1e212b", border: "1px solid #2d3142" }}>
                  <span className="inline-flex gap-1" style={{ color: "#64748b" }}>
                    <span className="animate-bounce" style={{ animationDelay: "0ms", fontSize: "18px", lineHeight: 1 }}>·</span>
                    <span className="animate-bounce" style={{ animationDelay: "150ms", fontSize: "18px", lineHeight: 1 }}>·</span>
                    <span className="animate-bounce" style={{ animationDelay: "300ms", fontSize: "18px", lineHeight: 1 }}>·</span>
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* ── Input ── */}
          <div className="px-4 pt-3 pb-2 shrink-0" style={{ background: "#111827", borderTop: "1px solid #1e212b" }}>
            <div className="flex items-center gap-2">
              <button onClick={() => fileRef.current?.click()} title="Subir CV (PDF)" aria-label="Adjuntar archivo"
                className="w-10 h-10 rounded-full flex items-center justify-center text-base transition hover:opacity-80 shrink-0"
                style={{ background: "rgba(255,255,255,0.04)", color: "#a7b3c6", border: "1px solid rgba(148,163,184,0.22)" }}>
                <Paperclip className="w-5 h-5" />
              </button>
              <input ref={fileRef} type="file" accept="application/pdf,.pdf" className="hidden" onChange={handleFile} />
              <button onClick={() => { setResaltarCamara(false); imageRef.current?.click(); }} title="Foto de cartel/tienda (OCR)" aria-label="Hacer foto"
                className={`w-10 h-10 rounded-full flex items-center justify-center text-base transition hover:opacity-80 shrink-0 ${resaltarCamara ? "animate-pulse" : ""}`}
                style={resaltarCamara
                  ? { background: "rgba(163,230,53,0.15)", color: "#d9f99d", border: "1px solid #a3e635", boxShadow: "0 0 0 3px rgba(163,230,53,0.25), 0 0 18px rgba(163,230,53,0.6)" }
                  : { background: "rgba(255,255,255,0.04)", color: "#a7b3c6", border: "1px solid rgba(148,163,184,0.22)" }}>
                <Camera className="w-5 h-5" />
              </button>
              <input ref={imageRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={handleImage} />
              <input
                value={input}
                onChange={e => setInput(e.target.value)}
                onKeyDown={e => e.key === "Enter" && !e.shiftKey && enviar(input)}
                placeholder={modoEntrevista ? "Escribe tu respuesta..." : "Escribe un mensaje..."}
                className="flex-1 min-w-0 rounded-lg px-4 py-2.5 text-sm focus:outline-none focus:ring-1 truncate"
                style={{
                  background: "#1e212b",
                  border: "1px solid #2d3142",
                  color: "#f1f5f9",
                  caretColor: "#22c55e",
                }}
              />
              <button
                onClick={() => enviar(input)}
                disabled={!input.trim() || cargando}
                aria-label="Enviar mensaje"
                className="w-10 h-10 rounded-full flex items-center justify-center transition disabled:opacity-30 hover:opacity-90 active:scale-95 shrink-0"
                style={{ background: input.trim() ? "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)" : "rgba(255,255,255,0.04)", color: input.trim() ? "#0b1406" : "#a7b3c6", border: "1px solid rgba(148,163,184,0.22)" }}>
                ➤
              </button>
            </div>
          </div>

          {/* ── Sugerencias (bajo el input) ── */}
          {mostrarSugerencias && (
            <div className="px-4 pb-2 pt-1.5 shrink-0" style={{ background: "#111827" }}>
              {logueado === false ? (
                <div className="flex gap-2">
                  <button onClick={() => router.push("/auth/registro")}
                    className="flex-1 py-2 rounded-lg text-[12px] font-semibold transition hover:opacity-90"
                    style={{ background: "#22c55e", color: "#0a1208" }}>
                    Crear cuenta gratis
                  </button>
                  <button onClick={() => router.push("/auth/login")}
                    className="flex-1 py-2 rounded-lg text-[12px] font-medium transition hover:opacity-80"
                    style={{ background: "#1e212b", color: "#94a3b8", border: "1px solid #2d3142" }}>
                    Ya tengo cuenta
                  </button>
                </div>
              ) : (
                <div className="relative">
                  <button
                    onClick={alternarAtajos}
                    className="flex items-center gap-1 mb-1.5 text-[10px] transition hover:opacity-80"
                    style={{ color: "#64748b" }}
                    aria-expanded={atajosVisibles}
                  >
                    {atajosVisibles ? <ChevronDown size={12} /> : <ChevronUp size={12} />}
                    {atajosVisibles ? "Ocultar atajos" : "Ver atajos"}
                  </button>
                  {/* Scroll horizontal de tarjetas */}
                  {atajosVisibles && (<>
                  <div 
                    className="flex gap-2 overflow-x-auto pb-1"
                    style={{ 
                      scrollbarWidth: 'none', 
                      msOverflowStyle: 'none',
                      WebkitOverflowScrolling: 'touch',
                    }}
                  >
                    {/* TODOS CON EL MISMO ACABADO. Antes cada atajo llevaba su
                        propio color y un glow de neon en el icono: seis colores
                        que no significaban nada. Ahora todos usan el acabado
                        suave de la aplicacion: fondo tenido al 6% y borde al 18%. */}
                    {SUGERENCIAS.map((s, i) => (
                      // Con el diseño de neón (7 nov 2026): cada atajo con su icono en un
                      // círculo de cristal del color que ya tenía en SUGERENCIAS.
                      <button key={i} onClick={() => s.href ? router.push(s.href) : enviar(s.msg ?? "")}
                        className={`cristal cristal-enlace tono-${TONO_DE_COLOR[s.color] || "verde"} flex flex-col items-start shrink-0 w-[148px] px-3 py-3 text-left active:scale-[0.98]`}
                        style={{ borderRadius: 16 }}>
                        <span className="icono-circulo mb-1.5" style={{ width: 32, height: 32 }} aria-hidden="true"><s.Icon size={15} /></span>
                        <p className="text-[12px] font-semibold leading-tight" style={{ color: "#f1f5f9" }}>
                          {s.label}
                        </p>
                        <p className="text-[11px] leading-tight mt-0.5" style={{ color: "#a7b3c6" }}>
                          {s.desc}
                        </p>
                      </button>
                    ))}
                  </div>
                  {/* Degradado indicador "hay más" */}
                  <div 
                    className="pointer-events-none absolute right-0 bottom-0 w-10"
                    style={{ top: 22, background: "linear-gradient(to right, transparent, #111827 70%)" }}
                  />
                  </>)}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ── Burbuja flotante (solo modo no incrustado) ── */}
      {!modoIncrustado && (
        <>
          <button
            onClick={() => { setAbierto(!abierto); setPulso(false); setNotif(false); }}
            className="fixed bottom-4 right-4 z-[9999] w-14 h-14 rounded-2xl flex items-center justify-center transition-all hover:scale-105 active:scale-95 overflow-hidden"
            style={{
              background: abierto ? "#1e212b" : "#111827",
              border: `1.5px solid ${abierto ? "#2d3142" : "#22c55e"}`,
              boxShadow: abierto ? "0 4px 16px rgba(0,0,0,0.5)" : "0 4px 20px rgba(34,197,94,0.25)",
              animation: pulso && !abierto ? "gusi-pulse 2.5s ease-in-out infinite" : "none",
            }}
          >
            {abierto ? (
              <span className="text-lg" style={{ color: "#64748b" }}>✕</span>
            ) : (
              <>
                <GuzziAvatar size={44} habla={false} />
                {notif && (
                  <span className="absolute -top-1 -right-1 w-4 h-4 rounded-full flex items-center justify-center text-[9px] font-bold"
                    style={{ background: "#ef4444", color: "white" }}>
                    1
                  </span>
                )}
              </>
            )}
          </button>

          {!abierto && pulso && (
            <div className="fixed z-[9998] px-3 py-2 rounded-xl text-[12px] font-medium pointer-events-none whitespace-nowrap"
              style={{
                bottom: "4.5rem", right: "4.5rem",
                background: "#111827", color: "#f1f5f9",
                border: "1px solid #2d3142",
                boxShadow: "0 4px 16px rgba(0,0,0,0.5)",
                animation: "gusi-tooltip 2s ease-in-out infinite",
              }}>
              ✨ Habla con Guzzi
            </div>
          )}
        </>
      )}

      <PantallaLlamada llamada={llamada} />

      <style jsx global>{`
        @keyframes gusi-pulse {
          0%, 100% { box-shadow: 0 4px 20px rgba(34,197,94,0.25); }
          50% { box-shadow: 0 4px 28px rgba(34,197,94,0.45); }
        }
        @keyframes gusi-tooltip {
          0%, 100% { opacity: 1; transform: translateY(0); }
          50% { opacity: 0.8; transform: translateY(-2px); }
        }
      `}</style>

      {/* ── Panel de envío inline ── */}
      {sendTarget && sessionToken && (
        <ChatSendPanel
          target={sendTarget}
          userId={userId}
          sessionToken={sessionToken}
          onClose={() => setSendTarget(null)}
          onSent={(msg: string) => {
            if (msg.startsWith("✅")) festejar();
            addMsg("gusi", msg);
            setSendTarget(null);
          }}
        />
      )}
    </>
  );
}

/** Formatea **bold** y _italic_ en el texto de Guzzi */
function formatGusiText(text: string): string {
  return text
    // Títulos markdown (#, ##, ###...): el chat no los renderiza — convertir a negrita
    // en vez de mostrar las almohadillas sueltas (detectado en QA integral)
    .replace(/^#{1,4}\s*(.+)$/gm, '<strong style="color:#f1f5f9;font-weight:600">$1</strong>')
    // LOS ENLACES TIENEN QUE SER ENLACES.
    //
    // Esto faltaba, y era el motivo de que pulsar "Ver oferta" no hiciera nada:
    // Guzzi escribe "[Ver oferta](https://…)" en markdown, pero aquí solo se
    // convertían negritas, cursivas y saltos de línea. El resultado en pantalla
    // era el texto literal "[Ver oferta](https://…)", sin nada que pulsar.
    //
    // Las rutas internas (/app/ofertas/…) se abren en la misma pantalla, para
    // no sacar al usuario de la aplicación. Las externas, en otra pestaña.
    // Solo se aceptan http, https y rutas que empiecen por "/": cualquier otra
    // cosa se deja como texto, que es lo que impide colar un "javascript:".
    .replace(/\[([^\]]+)\]\((https?:\/\/[^\s)]+|\/[^\s)]*)\)/g, (_m, texto, url) => {
      const interno = String(url).startsWith("/");
      const extra = interno ? "" : ' target="_blank" rel="noopener noreferrer"';
      return `<a href="${url}"${extra} style="color:#22c55e;text-decoration:underline;font-weight:600">${texto}</a>`;
    })
    .replace(/\*\*(.+?)\*\*/g, '<strong style="color:#f1f5f9;font-weight:600">$1</strong>')
    .replace(/_(.+?)_/g, '<em>$1</em>')
    .replace(/\n/g, '<br/>');
}
