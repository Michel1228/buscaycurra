"use client";

/**
 * Perfil — Solo datos personales básicos
 * Foto de perfil genérica (avatar), no la foto profesional del CV
 */

import { User, Gem, Lock, Sprout, KeyRound, LogOut, AlertTriangle, ArrowLeft, FileText, Trash2 } from "lucide-react";
import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { getSupabaseBrowser } from "@/lib/supabase-browser";
import { useRouter } from "next/navigation";
import InfoTooltip from "@/components/InfoTooltip";
import PushSubscribeButton from "@/components/PushSubscribeButton";
import WhatsAppSubscribeButton from "@/components/WhatsAppSubscribeButton";
import { isNativeIOS } from "@/lib/utils/platform";
import { useRevenueCat } from "@/lib/hooks/useRevenueCat";
import RestaurarComprasBoton from "@/components/RestaurarComprasBoton";
import MisAlertas from "@/components/MisAlertas";
import MisAvisosCursos from "@/components/MisAvisosCursos";
import { useSugerencias } from "@/components/Sugerencias";
import { ciudadesDe } from "@/lib/sugerencias";
import { dondeEstoy } from "@/lib/origen/donde-estoy";
import { RESUMEN_PLAN_EMPRESA, DIAS_PRUEBA } from "@/lib/plan-limits";

interface PerfilData {
  nombre: string;
  apellidos: string;
  telefono: string;
  email: string;
  ciudad: string;
  provincia: string;
  codigo_postal: string;
  sector: string;
}

const emptyPerfil: PerfilData = {
  nombre: "", apellidos: "", telefono: "", email: "", ciudad: "", provincia: "", codigo_postal: "", sector: "",
};

export default function PerfilPage() {
  const router = useRouter();
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [perfil, setPerfil] = useState<PerfilData>(emptyPerfil);
  const [guardado, setGuardado] = useState(false);
  // Sin esto no había forma de enterarse de que el guardado fallaba.
  const [guardando, setGuardando] = useState(false);
  const [errorGuardar, setErrorGuardar] = useState("");
  const [cargando, setCargando] = useState(true);
  const [tab, setTab] = useState<"perfil" | "seguridad" | "plan">("perfil");

  // Leer ?tab= de la URL solo en cliente (evita Suspense requirement en build)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const t = params.get("tab");
    if (t === "plan" || t === "seguridad") setTab(t);
    setIosNativo(isNativeIOS());
  }, []);
  const [iosNativo, setIosNativo] = useState(false);
  const [planActual, setPlanActual] = useState<"free" | "basico" | "esencial" | "pro" | "empresa">("free");
  const [planSource, setPlanSource] = useState<"stripe" | "revenuecat" | null>(null);
  const [cargandoPlan, setCargandoPlan] = useState(false);
  const [cargandoPortal, setCargandoPortal] = useState(false);
  const [errorPlan, setErrorPlan] = useState<string | null>(null);
  const [nuevaPassword, setNuevaPassword] = useState("");
  const [confirmarPassword, setConfirmarPassword] = useState("");
  const [msgSeguridad, setMsgSeguridad] = useState<{ tipo: "ok" | "error"; texto: string } | null>(null);
  const [cargandoPassword, setCargandoPassword] = useState(false);
  const [modalEliminar, setModalEliminar] = useState(false);
  const [textoConfirmar, setTextoConfirmar] = useState("");
  const [eliminando, setEliminando] = useState(false);
  const [errorEliminar, setErrorEliminar] = useState("");
  const inputConfirmarRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    async function init() {
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      if (!session) { router.push("/auth/login"); return; }
      setUserId(session.user.id);
      setEmail(session.user.email ?? "");

      const { data: p } = await getSupabaseBrowser().from("profiles")
        .select("full_name, phone, ciudad, provincia, codigo_postal, sector, plan, plan_source")
        .eq("id", session.user.id).single();

      // Fallback a metadatos de auth si el perfil no tiene nombre
      const metaName = (session.user.user_metadata?.full_name as string) || "";
      const fullName = (p?.full_name || metaName || "").trim();
      const parts = fullName.split(" ");
      setPerfil({
        nombre: parts[0] || "",
        apellidos: parts.slice(1).join(" ") || "",
        telefono: p?.phone || "",
        email: session.user.email || "",
        ciudad: p?.ciudad || "",
        provincia: p?.provincia || "",
        codigo_postal: p?.codigo_postal || "",
        sector: p?.sector || "",
      });
      if (p?.plan && ["basico", "esencial", "pro", "empresa"].includes(p.plan)) {
        setPlanActual(p.plan as "basico" | "esencial" | "pro" | "empresa");
      }
      if (p?.plan_source === "stripe" || p?.plan_source === "revenuecat") {
        setPlanSource(p.plan_source);
      }
      setCargando(false);
    }
    init();
  }, [router]);

  // Auto-guardar, SOLO si la persona ha cambiado algo. Antes se armaba en cuanto
  // se sabía quién era, antes de que llegara el perfil: con mala cobertura (la
  // consulta tardaba más de 3 s) guardaba los campos todavía vacíos y borraba
  // teléfono, ciudad, provincia, código postal y sector (auditoría del 3 oct
  // 2026). La ciudad es la que usan las alertas de ofertas.
  const tocadoRef = useRef(false);
  useEffect(() => {
    if (!userId || cargando || !tocadoRef.current) return;
    const timeout = setTimeout(() => guardarPerfil(), 3000);
    return () => clearTimeout(timeout);
  }, [perfil, userId, cargando]);

  async function guardarPerfil() {
    if (!userId || guardando) return;
    setGuardando(true);
    setErrorGuardar("");
    try {
      // EL GUARDADO PASA POR EL SERVIDOR, NO POR EL NAVEGADOR.
      //
      // Antes se escribía directamente en la tabla `profiles` con la clave
      // anónima, y eso dejó de funcionar al blindar la tabla para que nadie
      // pudiera cambiarse el plan desde el navegador. Devolvía
      // "permission denied for table profiles" (HTTP 403).
      //
      // Y lo peor no era el fallo, era que NO SE MIRABA: Supabase no lanza
      // excepción, devuelve { error }, así que el `catch` nunca saltaba y la
      // pantalla ponía "Guardado" igualmente. Un usuario de iPhone escribía su
      // nombre, veía el mensaje verde, salía, y no se había guardado nada.
      const session = (await getSupabaseBrowser().auth.getSession()).data.session;
      if (!session) { setErrorGuardar("Tu sesión ha caducado. Vuelve a entrar."); return; }

      const res = await fetch("/api/perfil/actualizar", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({
          full_name: `${perfil.nombre} ${perfil.apellidos}`.trim(),
          phone: perfil.telefono,
          ciudad: perfil.ciudad,
          provincia: perfil.provincia,
          codigo_postal: perfil.codigo_postal,
          sector: perfil.sector,
        }),
      });

      // Ahora sí se comprueba: solo se dice "guardado" cuando de verdad lo está.
      if (!res.ok) {
        const datos = await res.json().catch(() => ({}));
        setErrorGuardar(datos.error || "No se ha podido guardar. Inténtalo de nuevo.");
        return;
      }
      setGuardado(true);
      setTimeout(() => setGuardado(false), 2500);
    } catch {
      setErrorGuardar("Sin conexión. Comprueba tu internet e inténtalo otra vez.");
    } finally {
      setGuardando(false);
    }
  }

  function updateField(field: keyof PerfilData, value: string) {
    tocadoRef.current = true;
    setPerfil(prev => ({ ...prev, [field]: value }));
  }

  // Al escribir la ciudad, las del país donde está la persona (lib/sugerencias.ts).
  const [paisDeAqui, setPaisDeAqui] = useState<string | null>(null);
  useEffect(() => { setPaisDeAqui(dondeEstoy()); }, []);
  const opcionesCiudad = useMemo(() => ciudadesDe(paisDeAqui), [paisDeAqui]);
  const sugCiudad = useSugerencias({
    id: "sugerencias-perfil-ciudad", valor: perfil.ciudad, opciones: opcionesCiudad,
    onElegir: (c) => updateField("ciudad", c),
  });

  async function cambiarPassword() {
    if (nuevaPassword.length < 8) {
      setMsgSeguridad({ tipo: "error", texto: "La contraseña debe tener al menos 8 caracteres." });
      return;
    }
    if (nuevaPassword !== confirmarPassword) {
      setMsgSeguridad({ tipo: "error", texto: "Las contraseñas no coinciden." });
      return;
    }
    setCargandoPassword(true);
    setMsgSeguridad(null);
    try {
      const { error } = await getSupabaseBrowser().auth.updateUser({ password: nuevaPassword });
      if (error) {
        setMsgSeguridad({ tipo: "error", texto: error.message });
      } else {
        setMsgSeguridad({ tipo: "ok", texto: "Contraseña actualizada correctamente." });
        setNuevaPassword("");
        setConfirmarPassword("");
      }
    } catch {
      setMsgSeguridad({ tipo: "error", texto: "Error al cambiar la contraseña. Inténtalo de nuevo." });
    } finally {
      setCargandoPassword(false);
    }
  }

  async function cerrarTodasLasSesiones() {
    // Con confirmación: cierra también el móvil y el ordenador (8 nov 2026).
    if (!window.confirm("¿Cerrar la sesión en todos tus dispositivos? Tendrás que volver a entrar con tu correo y contraseña en cada uno.")) return;
    await getSupabaseBrowser().auth.signOut({ scope: "global" });
    router.push("/auth/login");
  }

  // Compras In-App de iOS (RevenueCat). En web estos valores no se usan.
  const { comprarPlan, comprando: comprandoIAP } = useRevenueCat();

  // Tras una compra IAP el plan lo activa el webhook server-side; reconsultamos
  // el perfil con reintentos cortos para reflejar el nuevo plan en la UI.
  async function recargarPlan() {
    for (let intento = 0; intento < 4; intento++) {
      await new Promise((r) => setTimeout(r, 1500));
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      if (!session) return;
      const { data: p } = await getSupabaseBrowser().from("profiles")
        .select("plan, plan_source").eq("id", session.user.id).single();
      if (p?.plan && ["basico", "esencial", "pro", "empresa"].includes(p.plan)) {
        setPlanActual(p.plan as "basico" | "esencial" | "pro" | "empresa");
        if (p.plan_source === "stripe" || p.plan_source === "revenuecat") setPlanSource(p.plan_source);
        return;
      }
    }
  }

  async function comprarConIAP(plan: "esencial" | "pro" | "empresa") {
    setErrorPlan(null);
    const res = await comprarPlan(plan);
    if (res.ok) {
      await recargarPlan();
    } else if (res.error) {
      setErrorPlan(res.error);
    }
    // Si el usuario canceló (res.cancelado), no mostramos error.
  }

  // Gestionar la suscripción activa: Stripe → portal web; RevenueCat → Ajustes de Apple.
  // En iOS nativo JAMÁS abrir el portal de Stripe (Apple 3.1.1: mecanismo externo).
  function gestionarSuscripcion() {
    if (planSource === "revenuecat") {
      window.location.href = "itms-apps://apps.apple.com/account/subscriptions";
    } else if (!iosNativo) {
      void irAPortal();
    }
  }

  async function irACheckout(plan: "esencial" | "pro" | "empresa") {
    setCargandoPlan(true);
    setErrorPlan(null);
    try {
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      if (!session) { router.push("/auth/login"); return; }
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ plan }),
      });
      const data = await res.json() as { url?: string; error?: string };
      if (data.url) { window.location.href = data.url; return; }
      if (data.error) setErrorPlan(data.error);
    } catch { setErrorPlan("Error de conexión. Inténtalo de nuevo."); }
    finally { setCargandoPlan(false); }
  }

  // QUIEN YA PAGA NO PASA POR EL CHECKOUT. /api/stripe/checkout rechaza (409
  // "Ya tienes un plan activo") a quien tiene una suscripción, así que un
  // Esencial que pulsaba "Contratar" en Pro se quedaba con un error y sin
  // poder pagar más (auditoría del 3 oct 2026). El cambio de plan se hace en
  // el portal de Stripe.
  function contratar(plan: "esencial" | "pro" | "empresa") {
    if (iosNativo) return void comprarConIAP(plan);
    if (planActual !== "free") return void irAPortal();
    return void irACheckout(plan);
  }
  const textoBoton = (plan: "esencial" | "pro" | "empresa") =>
    (iosNativo ? comprandoIAP === plan : planActual !== "free" ? cargandoPortal : cargandoPlan) ? "..."
      : !iosNativo && planActual !== "free" ? "Cambiar"
      // Semana gratis la primera vez en Esencial y Pro (lib/plan-limits.ts).
      : planActual === "free" && plan !== "empresa" ? `Probar ${DIAS_PRUEBA} días gratis` : "Contratar";

  async function irAPortal() {
    setCargandoPortal(true);
    setErrorPlan(null);
    try {
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      if (!session) { router.push("/auth/login"); return; }
      const res = await fetch("/api/stripe/portal", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
      });
      const data = await res.json() as { url?: string; error?: string };
      if (data.url) { window.location.href = data.url; return; }
      if (data.error) setErrorPlan(data.error);
    } catch { setErrorPlan("Error de conexión. Inténtalo de nuevo."); }
    finally { setCargandoPortal(false); }
  }

  async function eliminarCuenta() {
    if (textoConfirmar !== "ELIMINAR") return;
    setEliminando(true);
    setErrorEliminar("");
    try {
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      if (!session) { router.push("/auth/login"); return; }
      const res = await fetch("/api/user/delete-account", {
        method: "DELETE",
        headers: { Authorization: `Bearer ${session.access_token}` },
      });
      if (!res.ok) {
        const d = await res.json() as { error?: string };
        setErrorEliminar(d.error ?? "Error al eliminar la cuenta.");
        return;
      }
      await getSupabaseBrowser().auth.signOut();
      router.push("/?cuenta=eliminada");
    } catch {
      setErrorEliminar("Error de conexión. Inténtalo de nuevo.");
    } finally {
      setEliminando(false);
    }
  }

  if (cargando) {
    return (
      <div className="min-h-screen flex items-center justify-center pt-16" style={{ background: "#0f1117" }}>
        <div className="animate-spin rounded-full h-10 w-10 border-[3px]" style={{ borderColor: "#2d3142", borderTopColor: "#22c55e" }} />
      </div>
    );
  }

  const iniciales = () => {
    const n = perfil.nombre || email;
    const p = n.trim().split(" ").filter(Boolean);
    if (!p.length) return "?";
    return p.length === 1 ? p[0][0].toUpperCase() : (p[0][0] + p[p.length - 1][0]).toUpperCase();
  };

  return (
    <div className="min-h-screen pt-16" style={{ background: "#0f1117" }}>
      {/* VOLVER, BIEN A LA VISTA (8 nov 2026). Michel entraba en "Mi Plan"
          desde el menú y no veía cómo salir; abajo lo que encontraba era
          "Cerrar sesión". En la app del iPhone no hay botón de atrás del
          sistema: esta flecha lo es. Si no hay historial, a Inicio. */}
      <div className="max-w-2xl mx-auto px-4 pt-3">
        <button
          type="button"
          onClick={() => { if (window.history.length > 1) router.back(); else router.push("/app/bienvenida"); }}
          className="inline-flex items-center gap-2 min-h-[44px] px-4 rounded-full text-sm font-medium transition hover:opacity-80"
          style={{ color: "#dbe3ee", background: "rgba(12,15,22,0.86)", border: "1px solid rgba(148,163,184,0.2)" }}
          aria-label="Volver"
        >
          <ArrowLeft size={17} aria-hidden="true" /> Volver
        </button>
      </div>
      {/* Header */}
      <div className="px-4 py-8">
        <div className="max-w-2xl mx-auto flex items-center gap-5">
          <div className="w-16 h-16 rounded-2xl flex items-center justify-center text-2xl font-bold flex-shrink-0"
            style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)", color: "#0b1406" }}>
            {iniciales()}
          </div>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight" style={{ color: "#f8fafc" }}>
              {perfil.nombre ? `${perfil.nombre} ${perfil.apellidos}` : "Mi Perfil"}
            </h1>
            <p className="text-sm" style={{ color: "#8b98ad" }}>{email}</p>
          </div>
          {guardando && !errorGuardar && (
            <span className="ml-auto text-xs font-medium px-3 py-1 rounded-full" style={{ background: "rgba(148,163,184,0.12)", color: "#94a3b8" }}>
              Guardando…
            </span>
          )}
          {guardado && !guardando && (
            <span className="ml-auto text-xs font-medium px-3 py-1 rounded-full" style={{ background: "rgba(34,197,94,0.1)", color: "#22c55e" }}>
              ✅ Guardado
            </span>
          )}
          {/* El aviso rojo es la mitad que faltaba. Antes, si el guardado
              fallaba, salía el verde igualmente y el usuario se iba creyendo
              que sus datos estaban a salvo. */}
          {errorGuardar && !guardando && (
            <span className="ml-auto text-xs font-medium px-3 py-1 rounded-full" style={{ background: "rgba(239,68,68,0.12)", color: "#ef4444" }}>
              ⚠️ {errorGuardar}
            </span>
          )}
        </div>
      </div>

      {/* Tabs */}
      <div className="sticky top-14 z-10" style={{ background: "#0f1117", borderBottom: "1px solid rgba(148,163,184,0.14)" }}>
        <div className="max-w-2xl mx-auto px-4 flex">
          {[
            { id: "perfil" as const, label: "Mi Perfil", Icono: User, tono: "azul" },
            { id: "plan" as const, label: "Mi Plan", Icono: Gem, tono: "ambar" },
            { id: "seguridad" as const, label: "Seguridad", Icono: Lock, tono: "morado" },
          ].map(t => (
            // Pestañas con el diseño de neón (7 nov 2026): icono en círculo de
            // su color y la elegida en lima; antes eran emoji.
            <button key={t.id} onClick={() => setTab(t.id)}
              aria-pressed={tab === t.id}
              className="flex items-center gap-2 px-3 min-h-[48px] text-sm font-semibold border-b-2 transition"
              style={{
                borderColor: tab === t.id ? "#a3e635" : "transparent",
                color: tab === t.id ? "#ecfccb" : "#a7b3c6",
              }}>
              <span className={`icono-circulo tono-${tab === t.id ? "lima" : t.tono}`} style={{ width: 30, height: 30 }} aria-hidden="true"><t.Icono size={14} /></span>
              <span>{t.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* Contenido */}
      <main className="max-w-2xl mx-auto px-4 py-8">
        {tab === "perfil" && (
          <div className="space-y-6">
            <div className="rounded-xl p-5" style={{ background: "rgba(12,15,22,0.78)", border: "1px solid rgba(148,163,184,0.18)" }}>
              <h2 className="font-semibold text-sm mb-4" style={{ color: "#f1f5f9" }}><span className="icono-circulo tono-azul align-middle mr-2" style={{ width: 28, height: 28 }} aria-hidden="true"><User size={14} /></span>Datos personales</h2>
              <p className="text-xs mb-4" style={{ color: "#8b98ad" }}>
                Estos datos se usan para personalizar tu experiencia. El CV completo (foto, experiencia, formación) está en <button onClick={() => router.push("/app/curriculum")} className="underline" style={{ color: "#22c55e" }}>Mi CV</button>.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="sr-only" htmlFor="perfil-nombre">Nombre</label>
                <input id="perfil-nombre" placeholder="Nombre" value={perfil.nombre} onChange={e => updateField("nombre", e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#22c55e]/30 transition"
                  style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#f1f5f9" }} />
                <label className="sr-only" htmlFor="perfil-apellidos">Apellidos</label>
                <input id="perfil-apellidos" placeholder="Apellidos" value={perfil.apellidos} onChange={e => updateField("apellidos", e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#22c55e]/30 transition"
                  style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#f1f5f9" }} />
                <label className="sr-only" htmlFor="perfil-telefono">Teléfono</label>
                <input id="perfil-telefono" placeholder="Teléfono" value={perfil.telefono} onChange={e => updateField("telefono", e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#22c55e]/30 transition"
                  style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#f1f5f9" }} />
                <label className="sr-only" htmlFor="perfil-email">Email</label>
                <input id="perfil-email" placeholder="Email" value={perfil.email} readOnly
                  className="w-full px-4 py-2.5 rounded-lg text-sm cursor-default"
                  style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#8b98ad" }}
                  title="El email no se puede cambiar desde aquí" />
                <label className="sr-only" htmlFor="perfil-ciudad">Ciudad</label>
                <div className="relative">
                  <input id="perfil-ciudad" placeholder="Ciudad" value={perfil.ciudad} onChange={e => updateField("ciudad", e.target.value)}
                    {...sugCiudad.propsCampo}
                    className="w-full px-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#22c55e]/30 transition"
                    style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#f1f5f9" }} />
                  {sugCiudad.lista}
                </div>
                <label className="sr-only" htmlFor="perfil-provincia">Provincia</label>
                <input id="perfil-provincia" placeholder="Provincia" value={perfil.provincia} onChange={e => updateField("provincia", e.target.value)}
                  autoComplete="off"
                  className="w-full px-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#22c55e]/30 transition"
                  style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#f1f5f9" }} />
                <label className="sr-only" htmlFor="perfil-cpostal">Código Postal</label>
                <input id="perfil-cpostal" placeholder="Código Postal" value={perfil.codigo_postal} onChange={e => updateField("codigo_postal", e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#22c55e]/30 transition"
                  style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#f1f5f9" }} />
                <label className="sr-only" htmlFor="perfil-sector">Sector / Profesión</label>
                <input id="perfil-sector" placeholder="Sector / Profesión" value={perfil.sector} onChange={e => updateField("sector", e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#22c55e]/30 transition"
                  style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#f1f5f9" }} />
              </div>
            </div>

            {/* Notificaciones push */}
            <PushSubscribeButton />

            {/* WhatsApp — oculto mientras las alertas por WhatsApp estén
                desactivadas por coste (Meta cobra 0,0509 € por alerta en
                España). Ofrecerlo activaría un aviso que nunca llegaría.
                Se vuelve a mostrar poniendo NEXT_PUBLIC_WHATSAPP_ALERTAS=on,
                el mismo interruptor que reactiva el envío en send-alerts. */}
            {process.env.NEXT_PUBLIC_WHATSAPP_ALERTAS === "on" && <WhatsAppSubscribeButton />}

            {/* Mi Plan — acceso rápido destacado */}
            <div className="rounded-xl p-5 flex items-center gap-4 cursor-pointer hover:opacity-90 transition"
              onClick={() => setTab("plan")}
              style={{ background: "linear-gradient(135deg, rgba(168,85,247,0.12), rgba(34,197,94,0.06))", border: "1px solid rgba(168,85,247,0.25)" }}>
              <span className="icono-circulo tono-morado flex-shrink-0" style={{ width: 48, height: 48 }} aria-hidden="true">
                <Gem size={21} strokeWidth={1.9} />
              </span>
              <div className="flex-1">
                <h3 className="font-semibold text-sm" style={{ color: "#f1f5f9" }}>Mi Plan</h3>
                <p className="text-xs mt-0.5" style={{ color: "#94a3b8" }}>
                  {planActual === "free" ? "Plan gratuito — mejora desde 2,99 €/mes" : `Plan ${planActual.charAt(0).toUpperCase() + planActual.slice(1)} activo`}
                </p>
              </div>
              <span className="px-3 py-1.5 text-xs font-semibold rounded-lg flex-shrink-0"
                style={{ background: "rgba(168,85,247,0.15)", color: "#a855f7", border: "1px solid rgba(168,85,247,0.25)" }}>
                Ver plan →
              </span>
            </div>

            {/* Link al CV */}
            <div className="rounded-xl p-5 flex items-center gap-4" style={{ background: "rgba(12,15,22,0.78)", border: "1px solid rgba(148,163,184,0.18)" }}>
              <span className="icono-circulo tono-azul flex-shrink-0" style={{ width: 48, height: 48 }} aria-hidden="true">
                <FileText size={21} strokeWidth={1.9} />
              </span>
              <div className="flex-1">
                <h3 className="font-semibold text-sm" style={{ color: "#f1f5f9" }}>Tu CV completo</h3>
                <p className="text-xs mt-0.5" style={{ color: "#8b98ad" }}>Foto profesional, experiencia, formación, habilidades...</p>
              </div>
              <button onClick={() => router.push("/app/curriculum")}
                className="px-4 py-2 text-xs font-semibold rounded-lg transition"
                style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)", color: "#0b1406" }}>
                Ir a Mi CV →
              </button>
            </div>

            {/* Alertas de empleo: antes no había dónde verlas ni quitarlas */}
            <MisAlertas />
            {/* Los de cursos, aparte: no son alertas de ofertas */}
            <MisAvisosCursos />
          </div>
        )}

        {tab === "plan" && (() => {
          const PLANES_INFO = {
            free:     { emoji: "🥚", nombre: "Gratis",   color: "#8b98ad", desc: "Plan gratuito — 3 CVs/día" },
            basico:   { emoji: "🌱", nombre: "Básico",   color: "#22c55e", desc: "15 CVs/día · 100 CVs/semana · Carta IA personalizada" },
            esencial: { emoji: "🌱", nombre: "Esencial", color: "#22c55e", desc: "15 CVs/día · 100 CVs/semana · Carta IA personalizada" },
            pro:      { emoji: "⚡", nombre: "Pro",      color: "#a855f7", desc: "50 CVs/día · 350 CVs/semana · 100 consultas a Guzzi al día" },
            empresa:  { emoji: "🏢", nombre: "Empresa",  color: "#3b82f6", desc: RESUMEN_PLAN_EMPRESA },
          };
          const info = PLANES_INFO[planActual];
          return (
            <div className="space-y-5">
              {/* Plan actual */}
              <div className="rounded-xl p-5" style={{ background: "rgba(12,15,22,0.78)", border: `1px solid ${info.color}30` }}>
                <div className="flex items-center gap-3 mb-3">
                  <div className="text-3xl">{info.emoji}</div>
                  <div>
                    <p className="text-xs font-medium" style={{ color: "#8b98ad" }}>Plan actual</p>
                    <h2 className="text-lg font-bold" style={{ color: info.color }}>Plan {info.nombre}</h2>
                  </div>
                  <span className="ml-auto text-[11px] font-semibold px-3 py-1 rounded-full"
                    style={{ background: `${info.color}15`, color: info.color }}>
                    Activo
                  </span>
                </div>
                <p className="text-xs" style={{ color: "#94a3b8" }}>{info.desc}</p>
              </div>

              {/* Gestionar suscripción — Stripe (web) o App Store (iOS) según origen.
                  ⚠️ Apple 3.1.1 (rechazo build 20): en la app iOS NUNCA se puede enlazar
                  al portal de Stripe (mecanismo de pago externo). En iOS nativo el botón
                  solo aparece si la suscripción es de Apple (RevenueCat → itms-apps,
                  permitido); las de Stripe se gestionan desde la web. */}
              {planActual !== "free" && !(iosNativo && planSource !== "revenuecat") && (
                <div className="mt-4">
                  <button
                    onClick={() => gestionarSuscripcion()}
                    disabled={cargandoPortal && planSource !== "revenuecat"}
                    className="w-full py-2.5 text-sm font-semibold rounded-lg transition disabled:opacity-50"
                    style={{
                      background: "rgba(59,130,246,0.1)",
                      color: "#60a5fa",
                      border: "1px solid rgba(59,130,246,0.25)",
                    }}
                  >
                    {planSource === "revenuecat"
                      ? "Gestionar en App Store →"
                      : cargandoPortal ? "Cargando..." : "Gestionar suscripción →"}
                  </button>
                  <p className="text-[11px] text-center mt-1.5" style={{ color: "#8b98ad" }}>
                    Cambiar plan, método de pago o cancelar
                  </p>
                </div>
              )}

              {errorPlan && (
                <div className="rounded-xl px-4 py-3 text-sm" style={{ background: "rgba(239,68,68,0.1)", color: "#ef4444", border: "1px solid rgba(239,68,68,0.2)" }}>
                  ❌ {errorPlan}
                </div>
              )}

              {/* Opciones de upgrade */}
              {planActual !== "empresa" && (
                <div className="space-y-3">
                  <div className="flex items-center gap-2">
                    <p className="text-xs font-semibold" style={{ color: "#8b98ad" }}>Mejorar plan</p>
                    {!iosNativo && <InfoTooltip text="El pago se procesa con Stripe (seguro). Puedes cancelar en cualquier momento desde el portal de facturación. El cambio es inmediato." position="right" />}
                  </div>
                  {iosNativo && (
                    <p className="text-[11px] leading-relaxed" style={{ color: "#8b98ad" }}>
                      🍎 El pago se realiza de forma segura con tu cuenta de Apple. La primera vez, Esencial y Pro empiezan con {DIAS_PRUEBA} días gratis. La suscripción se renueva automáticamente; si la cancelas en Ajustes antes de que acabe la prueba, no pagas nada.
                    </p>
                  )}
                  {planActual === "free" && (
                    <div className="rounded-xl p-4 flex items-center justify-between"
                      style={{ background: "rgba(12,15,22,0.78)", border: "1px solid rgba(148,163,184,0.18)" }}>
                      <div>
                        <p className="text-sm font-semibold" style={{ color: "#f1f5f9" }}><Sprout size={14} className="inline mr-1 align-[-2px]" style={{ color: "#86efac" }} aria-hidden="true" />Plan Esencial — 2,99€/mes</p>
                        <p className="text-xs mt-0.5" style={{ color: "#8b98ad" }}>15 CVs/día · 100 CVs/semana · Carta IA personalizada · {DIAS_PRUEBA} días gratis la primera vez</p>
                      </div>
                      <button onClick={() => contratar("esencial")}
                        disabled={iosNativo ? comprandoIAP !== null : cargandoPlan}
                        className="btn-game px-4 py-2 text-xs ml-4 disabled:opacity-50 flex-shrink-0">
                        {textoBoton("esencial")}
                      </button>
                    </div>
                  )}
                  {(planActual === "free" || planActual === "esencial") && (
                    <div className="rounded-xl p-4 flex items-center justify-between"
                      style={{ background: "rgba(12,15,22,0.78)", border: "1px solid rgba(148,163,184,0.18)" }}>
                      <div>
                        <p className="text-sm font-semibold" style={{ color: "#f1f5f9" }}>Plan Pro — 9,99€/mes</p>
                        <p className="text-xs mt-0.5" style={{ color: "#8b98ad" }}>50 CVs/día · 350 CVs/semana · 100 consultas a Guzzi al día</p>
                      </div>
                      <button onClick={() => contratar("pro")}
                        disabled={iosNativo ? comprandoIAP !== null : cargandoPlan}
                        className="btn-game px-4 py-2 text-xs ml-4 disabled:opacity-50 flex-shrink-0">
                        {textoBoton("pro")}
                      </button>
                    </div>
                  )}
                  <div className="rounded-xl p-4 flex items-center justify-between"
                    style={{ background: "rgba(12,15,22,0.78)", border: "1px solid rgba(148,163,184,0.18)" }}>
                    <div>
                      <p className="text-sm font-semibold" style={{ color: "#f1f5f9" }}>Plan Empresa — 49,99€/mes</p>
                      <p className="text-xs mt-0.5" style={{ color: "#8b98ad" }}>{RESUMEN_PLAN_EMPRESA}</p>
                    </div>
                    <button onClick={() => contratar("empresa")}
                      disabled={iosNativo ? comprandoIAP !== null : cargandoPlan}
                      className="btn-game px-4 py-2 text-xs ml-4 disabled:opacity-50 flex-shrink-0">
                      {textoBoton("empresa")}
                    </button>
                  </div>
                  {iosNativo && <RestaurarComprasBoton className="pt-2" />}
                </div>
              )}
              {/* Restaurar compras también visible si ya tienes plan (iOS) */}
              {iosNativo && planActual === "empresa" && <RestaurarComprasBoton className="pt-1" />}

              {/* Link a precios */}
              <p className="text-xs text-center" style={{ color: "#8b98ad" }}>
                <button onClick={() => router.push("/precios")} className="underline hover:opacity-80" style={{ color: "#22c55e" }}>
                  Ver comparativa completa de planes →
                </button>
              </p>
            </div>
          );
        })()}

        {tab === "seguridad" && (
          <div className="space-y-5">
            {/* Cambiar contraseña */}
            <div className="rounded-xl p-5" style={{ background: "rgba(12,15,22,0.78)", border: "1px solid rgba(148,163,184,0.18)" }}>
              <h2 className="font-semibold text-sm mb-1" style={{ color: "#f1f5f9" }}><span className="icono-circulo tono-morado align-middle mr-2" style={{ width: 28, height: 28 }} aria-hidden="true"><KeyRound size={14} /></span>Cambiar contraseña</h2>
              <p className="text-xs mb-4" style={{ color: "#8b98ad" }}>Mínimo 8 caracteres.</p>
              <div className="space-y-3">
                <input
                  type="password"
                  placeholder="Nueva contraseña"
                  value={nuevaPassword}
                  onChange={e => setNuevaPassword(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#22c55e]/30 transition"
                  style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#f1f5f9" }}
                />
                <input
                  type="password"
                  placeholder="Confirmar nueva contraseña"
                  value={confirmarPassword}
                  onChange={e => setConfirmarPassword(e.target.value)}
                  className="w-full px-4 py-2.5 rounded-lg text-sm focus:outline-none focus:ring-2 focus:ring-[#22c55e]/30 transition"
                  style={{ background: "#0f1117", border: "1px solid rgba(148,163,184,0.18)", color: "#f1f5f9" }}
                />
                {msgSeguridad && (
                  <p className="text-xs px-3 py-2 rounded-lg"
                    style={{
                      background: msgSeguridad.tipo === "ok" ? "rgba(34,197,94,0.1)" : "rgba(239,68,68,0.1)",
                      color: msgSeguridad.tipo === "ok" ? "#22c55e" : "#ef4444",
                      border: `1px solid ${msgSeguridad.tipo === "ok" ? "rgba(34,197,94,0.2)" : "rgba(239,68,68,0.2)"}`,
                    }}>
                    {msgSeguridad.tipo === "ok" ? "✅ " : "❌ "}{msgSeguridad.texto}
                  </p>
                )}
                <button
                  onClick={cambiarPassword}
                  disabled={cargandoPassword || !nuevaPassword}
                  className="w-full py-2.5 text-sm font-semibold rounded-lg transition disabled:opacity-50"
                  style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)", color: "#0b1406" }}
                >
                  {cargandoPassword ? "Guardando..." : "Actualizar contraseña"}
                </button>
              </div>
            </div>

            {/* Sesiones */}
            <div className="rounded-xl p-5" style={{ background: "rgba(12,15,22,0.78)", border: "1px solid rgba(148,163,184,0.18)" }}>
              <h2 className="font-semibold text-sm mb-1" style={{ color: "#f1f5f9" }}><span className="icono-circulo tono-ambar align-middle mr-2" style={{ width: 28, height: 28 }} aria-hidden="true"><LogOut size={14} /></span>Cerrar sesión en todos los dispositivos</h2>
              <p className="text-xs mb-4" style={{ color: "#8b98ad" }}>Cierra sesión en todos los dispositivos donde hayas iniciado sesión.</p>
              <button
                onClick={cerrarTodasLasSesiones}
                className="px-5 py-2.5 text-sm font-semibold rounded-lg transition"
                style={{ background: "rgba(239,68,68,0.1)", color: "#ef4444", border: "1px solid rgba(239,68,68,0.2)" }}
              >
                Cerrar todas las sesiones
              </button>
            </div>

            {/* Legal — Política de privacidad y términos */}
            <div className="rounded-xl p-4 flex gap-4 text-xs" style={{ background: "rgba(12,15,22,0.78)", border: "1px solid rgba(148,163,184,0.18)" }}>
              <a href="/privacidad" target="_blank" rel="noopener noreferrer"
                className="hover:underline" style={{ color: "#8b98ad" }}>
                Política de privacidad
              </a>
              <span style={{ color: "#8b98ad" }}>·</span>
              <a href="/terminos" target="_blank" rel="noopener noreferrer"
                className="hover:underline" style={{ color: "#8b98ad" }}>
                Términos de uso
              </a>
            </div>

            {/* Zona de peligro */}
            <div className="rounded-xl p-5" style={{ background: "rgba(239,68,68,0.04)", border: "1px solid rgba(239,68,68,0.15)" }}>
              <h2 className="font-semibold text-sm mb-1" style={{ color: "#ef4444" }}><AlertTriangle size={15} className="inline mr-1.5 align-[-2px]" aria-hidden="true" />Zona de peligro</h2>
              <p className="text-xs mb-4" style={{ color: "#94a3b8" }}>
                Elimina tu cuenta y todos tus datos de forma permanente. Si tienes un plan activo, se cancelará automáticamente. Esta acción no se puede deshacer.
              </p>
              <button
                onClick={() => { setModalEliminar(true); setTextoConfirmar(""); setErrorEliminar(""); setTimeout(() => inputConfirmarRef.current?.focus(), 100); }}
                className="px-5 py-2.5 text-sm font-semibold rounded-lg transition hover:opacity-90"
                style={{ background: "rgba(239,68,68,0.12)", color: "#ef4444", border: "1px solid rgba(239,68,68,0.25)" }}
              >
                Eliminar mi cuenta y datos
              </button>
            </div>
          </div>
        )}
      </main>

      {/* Modal de confirmación de eliminación */}
      {modalEliminar && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ background: "rgba(0,0,0,0.75)", backdropFilter: "blur(4px)" }}
          onClick={(e) => { if (e.target === e.currentTarget) setModalEliminar(false); }}
        >
          <div className="w-full max-w-md rounded-2xl p-6" style={{ background: "rgba(12,15,22,0.78)", border: "1px solid rgba(239,68,68,0.2)" }}>

            {/* Cabecera */}
            <div className="flex items-start gap-3 mb-5">
              <div className="w-10 h-10 rounded-full flex items-center justify-center flex-shrink-0"
                style={{ background: "rgba(239,68,68,0.12)", border: "1px solid rgba(239,68,68,0.35)", color: "#f87171" }} aria-hidden="true">
                <Trash2 size={18} strokeWidth={1.9} />
              </div>
              <div>
                <h2 className="text-base font-bold" style={{ color: "#f1f5f9" }}>Eliminar cuenta y datos</h2>
                <p className="text-xs mt-0.5" style={{ color: "#8b98ad" }}>Esta acción es permanente e irreversible.</p>
              </div>
            </div>

            {/* Lo que se borrará */}
            <div className="rounded-xl p-4 mb-5 space-y-1.5" style={{ background: "rgba(239,68,68,0.05)", border: "1px solid rgba(239,68,68,0.1)" }}>
              <p className="text-xs font-semibold mb-2" style={{ color: "#ef4444" }}>Se eliminará permanentemente:</p>
              {[
                "Tu perfil y datos personales",
                "Tu CV y toda la información subida",
                "Historial de candidaturas y envíos",
                "Ofertas guardadas y alertas de empleo",
                "Conversaciones con Guzzi",
                "Reviews de empresas publicadas",
                "Suscripción activa de Stripe (sin reembolso)",
              ].map(item => (
                <div key={item} className="flex items-center gap-2">
                  <span className="text-[10px]" style={{ color: "#ef4444" }}>✕</span>
                  <span className="text-xs" style={{ color: "#94a3b8" }}>{item}</span>
                </div>
              ))}
            </div>

            {/* Input de confirmación */}
            <div className="mb-4">
              <p className="text-xs mb-2" style={{ color: "#8b98ad" }}>
                Escribe <strong style={{ color: "#f1f5f9" }}>ELIMINAR</strong> para confirmar:
              </p>
              <input
                ref={inputConfirmarRef}
                type="text"
                value={textoConfirmar}
                onChange={e => setTextoConfirmar(e.target.value)}
                onKeyDown={e => e.key === "Enter" && textoConfirmar === "ELIMINAR" && void eliminarCuenta()}
                placeholder="ELIMINAR"
                className="w-full px-4 py-2.5 rounded-lg text-sm font-mono focus:outline-none focus:ring-2 transition"
                style={{
                  background: "#0f1117",
                  border: `1px solid ${textoConfirmar === "ELIMINAR" ? "rgba(239,68,68,0.4)" : "#2d3142"}`,
                  color: textoConfirmar === "ELIMINAR" ? "#ef4444" : "#f1f5f9",
                }}
              />
            </div>

            {errorEliminar && (
              <p className="text-xs mb-4 px-3 py-2 rounded-lg" style={{ background: "rgba(239,68,68,0.1)", color: "#ef4444", border: "1px solid rgba(239,68,68,0.2)" }}>
                ❌ {errorEliminar}
              </p>
            )}

            {/* Botones */}
            <div className="flex gap-3">
              <button
                onClick={() => setModalEliminar(false)}
                disabled={eliminando}
                className="flex-1 py-2.5 text-sm font-medium rounded-lg transition hover:opacity-80 disabled:opacity-50"
                style={{ background: "#252836", color: "#94a3b8" }}
              >
                Cancelar
              </button>
              <button
                onClick={() => void eliminarCuenta()}
                disabled={textoConfirmar !== "ELIMINAR" || eliminando}
                className="flex-1 py-2.5 text-sm font-bold rounded-lg transition disabled:opacity-40"
                style={{
                  background: textoConfirmar === "ELIMINAR" ? "rgba(239,68,68,0.9)" : "rgba(239,68,68,0.2)",
                  color: "#fff",
                }}
              >
                {eliminando ? "Eliminando..." : "Eliminar para siempre"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
