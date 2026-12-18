"use client";

import { useState, useEffect } from "react";
import { useRouter } from "next/navigation";
import { getSupabaseBrowser } from "@/lib/supabase-browser";
import Link from "next/link";
import LogoGusano from "@/components/LogoGusano";
import { isNativeIOS } from "@/lib/utils/platform";
import { COOKIE_CUENTA } from "@/lib/auth/destino";
// LOS NUMEROS SALEN DE AQUI, NO SE ESCRIBEN A MANO.
//
// Esta pagina tenia sus propias cifras y se habian separado del codigo: decia
// "Sin envios de CV" en el plan gratuito cuando el codigo da 3 al dia, "3
// busquedas por camara" cuando son 2, y "2 consultas a Guzzi (total)" cuando
// son 15 diarias. Dos sitios escribiendo lo mismo por separado siempre acaban
// diciendo cosas distintas.
import { LIMITS, DIAS_PRUEBA } from "@/lib/plan-limits";
import { useRevenueCat } from "@/lib/hooks/useRevenueCat";
import RestaurarComprasBoton from "@/components/RestaurarComprasBoton";
import { Bot, Zap, Building2, Sprout, Egg, Star, CreditCard, Check, X, Apple } from "lucide-react";
import { NUM_PAISES } from "@/lib/paises";
import PublicFooter from "@/components/PublicFooter";
import FondoOleaje from "@/components/FondoOleaje";

// El color de cada plan en el diseño de neón (7 nov 2026).
const TONO_PLAN: Record<string, string> = { free: "neutro", esencial: "verde", pro: "lima", empresa: "ambar" };

const PLANES = [
  {
    id: "free", nombre: "Gratis", precio: "0€", periodo: "para siempre", PlanIcon: Egg,
    desc: "Para buscar trabajo de verdad, sin pagar",
    // El plan gratuito SI envia CV, y eso es lo que nos separa de InfoJobs: alli
    // te apuntas gratis y luego buscas tu. Esconderlo detras de un "Sin envios
    // de CV" era tirar el mejor argumento que tenemos, y ademas era falso.
    badge: `${LIMITS.free.enviosCVDia} envíos de CV al día`,
    items: [
      { t: `${LIMITS.free.enviosCVDia} envíos de CV al día`, ok: true, highlight: true },
      { t: `${LIMITS.free.guzziMaxConsultasDia} consultas a Guzzi al día`, ok: true, highlight: false },
      { t: `${LIMITS.free.camaraMaxUsos} búsquedas por cámara al mes`, ok: true, highlight: false },
      { t: `${LIMITS.free.cvConIAGratis} CV creado con IA`, ok: true, highlight: false },
      { t: `Búsqueda en ${NUM_PAISES} países`, ok: true, highlight: false },
      { t: `${LIMITS.free.ofertasGuardadas} ofertas guardadas`, ok: true, highlight: false },
      { t: "Pipeline kanban", ok: true, highlight: false },
      { t: "Comparador salarios", ok: true, highlight: false },
      // La carta la escribe la IA en cada envío también en el plan gratis (lib/cv-sender/worker.ts);
      // lo de pago es verla y editarla antes de mandarla (22 oct 2026).
      { t: "Carta escrita por IA en cada envío", ok: true, highlight: false },
      { t: "Ver y editar la carta antes de enviar", ok: false, highlight: false },
      { t: `${LIMITS.free.entrevistasSemana} ensayos de entrevista con voz a la semana`, ok: true, highlight: false },
    ],
    dest: false, btn: "Empezar gratis", accion: "registro" as const,
  },
  {
    id: "esencial", nombre: "Esencial", precio: "2,99€", periodo: "/mes", PlanIcon: Sprout,
    // 10 dic 2026: decía «Menos que un café al mes», y es falso (un café cuesta más de 1,50 €; dos ya pasan de 2,99 €)
    desc: "Unos 10 céntimos al día",
    badge: `${DIAS_PRUEBA} días gratis`,
    items: [
      { t: `${LIMITS.esencial.camaraMaxUsos} búsquedas/mes por cámara`, ok: true, highlight: false },
      { t: "30 consultas/día a Guzzi", ok: true, highlight: true },
      { t: "15 envíos CV/día", ok: true, highlight: false },
      { t: "100 envíos CV/semana", ok: true, highlight: false },
      { t: "Ver y editar la carta antes de enviar", ok: true, highlight: false },
      { t: "Ensayos de entrevista sin límite", ok: true, highlight: false },
      { t: "3 CVs con IA", ok: true, highlight: false },
      { t: "50 ofertas guardadas", ok: true, highlight: false },
      { t: "Soporte prioritario", ok: false, highlight: false },
    ],
    dest: false, btn: `Probar ${DIAS_PRUEBA} días gratis`, prueba: true, accion: "esencial" as const,
  },
  {
    id: "pro", nombre: "Pro", precio: "9,99€", periodo: "/mes", PlanIcon: Zap,
    desc: "Para profesionales serios",
    items: [
      { t: `${LIMITS.pro.camaraMaxUsos} búsquedas/mes por cámara`, ok: true, highlight: false },
      { t: "100 consultas/día a Guzzi", ok: true, highlight: true },
      { t: "50 envíos CV/día", ok: true, highlight: false },
      { t: "350 envíos CV/semana", ok: true, highlight: false },
      { t: "Ver y editar la carta antes de enviar", ok: true, highlight: false },
      { t: "Ensayos de entrevista sin límite", ok: true, highlight: false },
      { t: "10 CVs con IA", ok: true, highlight: false },
      { t: "200 ofertas guardadas", ok: true, highlight: false },
      { t: "Soporte prioritario", ok: true, highlight: false },
    ],
    dest: true, btn: `Probar ${DIAS_PRUEBA} días gratis`, prueba: true, accion: "pro" as const,
  },
  {
    id: "empresa", nombre: "Empresa", precio: "49,99€", periodo: "/mes", PlanIcon: Building2,
    // PARA EMPRESAS (17 oct 2026). Se vendía con ventajas de quien busca
    // trabajo ("200 envíos de CV al día") y sin decir lo que una empresa compra:
    // ver a los candidatos. Y "Soporte 24/7" con el tick puesto, cuando no hay
    // nadie de guardia ni un correo que reciba (el dominio no tiene MX).
    // 21 nov 2026 (Michel): ver candidatos dejó de ir con este plan (gratis
    // para las verificadas). 17 dic 2026 (Michel): vuelve a ir con él, pero
    // solo con la empresa verificada (/empresas/alta); pagar solo no abre nada.
    desc: "Envíos de CV y Guzzi sin límite",
    items: [
      { t: `${LIMITS.empresa.enviosCVDia} envíos de CV al día`, ok: true, highlight: true },
      { t: "Guzzi IA ilimitado", ok: true, highlight: false },
      { t: `${LIMITS.empresa.camaraMaxUsos} búsquedas/mes por cámara`, ok: true, highlight: false },
      { t: "Todo lo del plan Pro, con más envíos de CV", ok: true, highlight: false },
      { t: "Ver candidatos de tu sector (nombre, contacto y CV) cuando verificamos tu empresa", ok: true, highlight: true },
      // NO SE VENDE LO QUE NO EXISTE. Esto salia con el tick puesto en un plan
      // de 49,99 EUR, y no hay ninguna API para clientes: ni ruta, ni claves,
      // ni forma de darla de alta. Comprobado con grep en todo el proyecto —
      // apiAccess solo aparece en plan-limits.ts y para pintar este check.
      // Se marca como lo que es hasta que exista de verdad.
      { t: "API e integraciones (próximamente)", ok: false, highlight: false },
    ],
    dest: false, btn: "Elegir Empresa", accion: "empresa" as const,
  },
];

export default function PreciosPage() {
  const router = useRouter();
  const [cargando, setCargando] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [iosNativo, setIosNativo] = useState(false);
  const { comprarPlan, comprando: comprandoIAP } = useRevenueCat();

  useEffect(() => { setIosNativo(isNativeIOS()); }, []);

  // EL PLAN QUE SE ELIGIÓ ANTES DE TENER CUENTA (17 dic 2026, contraste del
  // informe de ChatGPT). Sin sesión, «Elegir Esencial» llevaba al login a
  // secas y el plan se perdía. Ahora va al alta con destino /precios?plan=…;
  // al volver, el plan sale marcado con «Continuar con…». No se cobra nada
  // sin que la persona lo pulse.
  const [planMarcado, setPlanMarcado] = useState<string | null>(null);
  useEffect(() => {
    const p = new URLSearchParams(window.location.search).get("plan");
    if (p === "esencial" || p === "pro" || p === "empresa") setPlanMarcado(p);
  }, []);
  const irAlAlta = (planId: string) => {
    const destino = encodeURIComponent(`/precios?plan=${planId}`);
    // En este dispositivo ya hubo una cuenta: a entrar, no a registrarse.
    const yaTuvoCuenta = typeof document !== "undefined" && document.cookie.includes(`${COOKIE_CUENTA}=1`);
    router.push(yaTuvoCuenta ? `/auth/login?redirect=${destino}` : `/auth/registro?destino=${destino}`);
  };

  // Compra vía Apple In-App Purchase (RevenueCat) en la app nativa de iOS.
  const handlePlanIAP = async (plan: typeof PLANES[0]) => {
    setError("");
    if (plan.accion === "registro") { router.push("/auth/registro"); return; }
    const { data: { session } } = await getSupabaseBrowser().auth.getSession();
    if (!session) { irAlAlta(plan.id); return; }
    // Evitar doble suscripción si ya hay un plan activo (p. ej. comprado en web con Stripe).
    const { data: perfil } = await getSupabaseBrowser().from("profiles")
      .select("plan").eq("id", session.user.id).single();
    if (perfil?.plan && perfil.plan !== "free") {
      setError("Ya tienes un plan activo. Gestiónalo desde tu perfil.");
      return;
    }
    const res = await comprarPlan(plan.accion as "esencial" | "pro" | "empresa");
    if (res.ok) { router.push("/app/gusi"); }
    else if (res.error) { setError(res.error); }
  };

  const handlePlan = async (plan: typeof PLANES[0]) => {
    setError("");
    if (plan.accion === "registro") { router.push("/auth/registro"); return; }
    setCargando(plan.id);
    try {
      const { data: { session } } = await getSupabaseBrowser().auth.getSession();
      if (!session) { irAlAlta(plan.id); return; }
      const res = await fetch("/api/stripe/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ plan: plan.accion }),
      });
      const data = await res.json() as { url?: string; error?: string };
      if (!res.ok || data.error) { setError(data.error ?? "Error al iniciar el pago."); return; }
      if (data.url) window.location.href = data.url;
    } catch { setError("Error de red."); }
    finally { setCargando(null); }
  };

  return (
    <div className="ui-neon min-h-screen px-4 py-16 relative overflow-hidden" style={{ background: "transparent" }}>

      {/* Fondo: el oleaje de toda la aplicación */}
      <FondoOleaje />

      <div className="max-w-5xl mx-auto relative z-10">
        {/* Header */}
        <div className="text-center mb-14">
          <Link href="/" className="inline-flex items-center gap-2 mb-6">
            <LogoGusano size={36} animated />
            <span className="font-extrabold text-lg tracking-tight"><span style={{ color: "#f8fafc" }}>Buscay</span><span className="texto-neon">Curra</span></span>
          </Link>
          <h1 className="text-3xl md:text-5xl font-extrabold tracking-tight mb-3" style={{ color: "#f8fafc" }}>
            Planes y <span className="texto-neon">precios</span>
          </h1>
          <p className="text-base" style={{ color: "#a7b3c6" }}>
            Sin permanencia. Cancela cuando quieras. Evoluciona a tu ritmo.
          </p>
          <p className="inline-block mt-4 px-4 py-1.5 rounded-full text-sm font-bold"
            style={{ background: "rgba(163,230,53,0.12)", color: "#d9f99d", border: "1px solid rgba(163,230,53,0.4)" }}>
            Prueba Esencial o Pro {DIAS_PRUEBA} días gratis
          </p>
        </div>

        {iosNativo && (
          <div className="max-w-md mx-auto mb-8 rounded-xl p-5 text-center"
            style={{ background: "rgba(34,197,94,0.07)", border: "1px solid rgba(34,197,94,0.2)" }}>
            <Apple size={28} className="mx-auto mb-2" style={{ color: "#94a3b8" }} />
            <p className="font-semibold text-sm mb-1" style={{ color: "#f1f5f9" }}>
              Pago seguro con tu cuenta de Apple
            </p>
            <p className="text-xs" style={{ color: "#a7b3c6" }}>
              La primera vez que te suscribes con tu cuenta de Apple, los {DIAS_PRUEBA} primeros días son gratis. Después se renueva cada mes de forma automática; si la cancelas en Ajustes antes de que acabe la prueba, no pagas nada.
            </p>
          </div>
        )}

        {error && (
          <div className="max-w-md mx-auto mb-6 rounded-xl px-4 py-3 text-sm"
            style={{ background: "#2a1a1a", border: "1px solid #ff606030", color: "#ff8080" }}>
            {error}
          </div>
        )}

        {planMarcado && (() => {
          const elegido = PLANES.find((p) => p.id === planMarcado);
          if (!elegido) return null;
          return (
            <div className="max-w-md mx-auto mb-8 rounded-xl p-5 text-center"
              style={{ background: "rgba(163,230,53,0.08)", border: "1px solid rgba(163,230,53,0.35)" }}>
              <p className="font-semibold text-sm mb-3" style={{ color: "#f1f5f9" }}>
                Te habías quedado en el plan {elegido.nombre}
              </p>
              <button onClick={() => iosNativo ? handlePlanIAP(elegido) : handlePlan(elegido)}
                disabled={iosNativo ? comprandoIAP !== null : cargando === elegido.id}
                className="btn-game px-5 py-2.5 text-sm disabled:opacity-60">
                {cargando === elegido.id ? "Abriendo…" : `Continuar con ${elegido.nombre}`}
              </button>
            </div>
          );
        })()}

        {/* Grid de planes */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-5 items-start">
          {PLANES.map((plan) => (
            <div key={plan.id}
              className={`cristal tono-${TONO_PLAN[plan.id] || "neutro"} p-7 text-center relative flex flex-col ${plan.dest ? "lg:scale-[1.03]" : ""}`}
              style={plan.dest ? { borderColor: "rgba(163,230,53,0.6)", boxShadow: "inset 0 1px 0 rgba(255,255,255,0.06), 0 0 0 1px rgba(163,230,53,0.2), 0 24px 60px -24px rgba(163,230,53,0.8)" } : {}}>

              {plan.dest && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <span className="badge-game badge-dorado text-[10px] flex items-center gap-1"><Star size={10} className="inline" /> Recomendado</span>
                </div>
              )}

              {plan.badge && (
                <div className="absolute -top-3 left-1/2 -translate-x-1/2">
                  <span className="text-[10px] px-3 py-0.5 rounded-full font-medium whitespace-nowrap"
                    style={"prueba" in plan && plan.prueba
                      ? { background: "rgba(10,20,8,0.95)", color: "#d9f99d", border: "1px solid rgba(163,230,53,0.5)" }
                      : { background: "rgba(20,10,12,0.95)", color: "#fca5a5", border: "1px solid rgba(239,68,68,0.4)" }}>
                    {plan.badge}
                  </span>
                </div>
              )}

              <div className="flex justify-center mb-3">
                <span className="icono-circulo" style={{ width: 60, height: 60 }} aria-hidden="true"><plan.PlanIcon size={28} /></span>
              </div>
              <h2 className="text-xl font-bold" style={{ color: "#f8fafc" }}>{plan.nombre}</h2>
              <p className="text-xs mt-1 mb-4" style={{ color: "#a7b3c6" }}>{plan.desc}</p>

              <div className="mb-5">
                <span className="text-4xl font-black" style={{ color: plan.dest ? "#d9f99d" : "var(--tono-texto)" }}>
                  {plan.precio}
                </span>
                <span className="text-sm ml-1" style={{ color: "#a7b3c6" }}>{plan.periodo}</span>
                {"prueba" in plan && plan.prueba && (
                  <p className="text-[11px] mt-1.5 font-semibold" style={{ color: "#d9f99d" }}>
                    La primera vez, {DIAS_PRUEBA} días gratis. Cancela antes y no pagas nada.
                  </p>
                )}
              </div>

              <ul className="space-y-2.5 mb-6 text-left flex-1">
                {plan.items.map((item) => {
                  const itemColor = item.highlight ? "#f1f5f9" : item.ok ? "#cbd5e1" : "#8b98ad";
                  const itemWeight = item.highlight ? 600 : 400;
                  return (
                  <li key={item.t} className="flex items-start gap-2 text-sm">
                    <span className="mt-0.5 w-4 h-4 rounded-full flex items-center justify-center flex-shrink-0"
                      style={{
                        background: item.ok ? "rgba(163,230,53,0.15)" : "rgba(148,163,184,0.12)",
                        color: item.ok ? "#bef264" : "#8b98ad",
                      }}>
                      {item.ok ? <Check size={10} strokeWidth={3} /> : <X size={10} strokeWidth={3} />}
                    </span>
                    <span style={{ color: itemColor, fontWeight: itemWeight }}>{item.t}</span>
                  </li>
                )})}
              </ul>

              {iosNativo ? (
                <button onClick={() => void handlePlanIAP(plan)} disabled={comprandoIAP !== null}
                  className={plan.dest ? "btn-game w-full" : "btn-game-outline w-full"}
                  style={{ opacity: comprandoIAP !== null ? 0.6 : 1 }}>
                  {comprandoIAP === plan.accion ? "Procesando..." : plan.btn}
                </button>
              ) : (
                <button onClick={() => void handlePlan(plan)} disabled={cargando === plan.id}
                  className={plan.dest ? "btn-game w-full" : "btn-game-outline w-full"}
                  style={{ opacity: cargando === plan.id ? 0.6 : 1 }}>
                  {cargando === plan.id ? "Procesando..." : plan.btn}
                </button>
              )}
            </div>
          ))}
        </div>

        {!iosNativo && (
          <p className="text-center text-xs mt-10 flex items-center justify-center gap-1.5" style={{ color: "#a7b3c6" }}>
            <CreditCard size={12} />Pago seguro con Stripe · {DIAS_PRUEBA} días gratis la primera vez · Te avisamos antes del primer cobro · Cancela cuando quieras
          </p>
        )}

        {iosNativo && <RestaurarComprasBoton className="mt-10" />}

        <div className="text-center mt-6">
          <Link href="/" className="text-sm hover:underline" style={{ color: "#a7b3c6" }}>
            ← Volver a la landing
          </Link>
        </div>
      </div>
      <PublicFooter />
    </div>
  );
}
