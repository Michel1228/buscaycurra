"use client";

import { useState, useEffect, Suspense } from "react";
import { getSupabaseBrowser } from "@/lib/supabase-browser";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import Image from "next/image";
import FondoOleaje from "@/components/FondoOleaje";
import { GuzziBrillo } from "@/components/neon/Neon";
import { Globe, Target, Clock } from "lucide-react";
import { NUM_PAISES } from "@/lib/paises";
import { pedirBienvenida } from "@/lib/onboarding/pedir-bienvenida";
import { destinoSeguro, marcarQueTieneCuenta } from "@/lib/auth/destino";
import { isNativeIOS } from "@/lib/utils/platform";

function LoginPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Tutoriales en vídeo también al entrar (19 dic 2026). En el iPhone no: el
  // vídeo general enseña precios y Apple no deja (norma 3.1), como en Ayuda.
  const [iosNativo, setIosNativo] = useState(true);
  useEffect(() => { setIosNativo(isNativeIOS()); }, []);
  const [email, setEmail] = useState("");
  const [contrasena, setContrasena] = useState("");
  const [verContrasena, setVerContrasena] = useState(false);
  const [cargando, setCargando] = useState(false);
  const [error, setError] = useState("");
  const [sinConfirmar, setSinConfirmar] = useState(false);
  const [reenvio, setReenvio] = useState<"" | "enviando" | "hecho" | "error">("");

  const reenviarConfirmacion = async () => {
    setReenvio("enviando");
    const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || (typeof window !== "undefined" ? window.location.origin : "");
    const { error: rErr } = await getSupabaseBrowser().auth.resend({
      type: "signup",
      email: email.trim(),
      options: { emailRedirectTo: `${siteUrl}/auth/callback` },
    });
    setReenvio(rErr ? "error" : "hecho");
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (!email.trim().includes("@")) {
      setError("Introduce un email válido.");
      return;
    }
    setCargando(true);
    setSinConfirmar(false);
    try {
      const { data: entrada, error: err } = await getSupabaseBrowser().auth.signInWithPassword({
        email: email.trim(),
        password: contrasena,
      });
      if (err) {
        if (err.message.includes("Invalid login")) setError("Email o contraseña incorrectos.");
        else if (err.message.includes("Email not confirmed")) {
          setError("Te falta confirmar tu correo. Busca el correo «Confirma tu cuenta en BuscayCurra» (mira también en Spam o en Promociones) y pulsa el botón.");
          setSinConfirmar(true);
        }
        else setError("Error al iniciar sesión. Inténtalo de nuevo.");
        return;
      }
      // La bienvenida también al entrar: si la confirmación del correo se abrió
      // en otro navegador, este es el primer momento con sesión (ver
      // lib/onboarding/pedir-bienvenida.ts). El servidor solo la hace una vez.
      pedirBienvenida(entrada.session?.access_token);
      // Este dispositivo ya tiene cuenta: si se cierra la sesión, al login.
      marcarQueTieneCuenta();

      // El middleware guarda en ?redirect= la página que el usuario quería ver
      // antes de que le pidiéramos entrar. Ignorarlo perdía el destino de
      // cualquier enlace profundo (una oferta, un email, una notificación).
      const destino = searchParams.get("redirect");
      // Fuera de /app/ solo se admiten la página de candidatos y el alta de
      // empresa (exactas): una ruta libre aquí permitiría redirigir a cualquier sitio.
      const valido = destino && (destinoSeguro(destino) || destino === "/empresas/candidatos" || destino === "/empresas/alta");
      // Quien se registró desde una oferta (o un botón de la web) y confirmó
      // el correo en otro navegador entra aquí sin ?redirect=: se le lleva a
      // donde iba la primera semana (el registro guarda el destino en la cuenta).
      const deLaCuenta = entrada.user?.user_metadata?.destino;
      const reciente = entrada.user?.created_at && Date.now() - new Date(entrada.user.created_at).getTime() < 7 * 86400000;
      const aLaOferta = reciente ? destinoSeguro(deLaCuenta) : null;
      router.push(valido ? destino : aLaOferta || "/app/bienvenida");
    } catch {
      setError("Error inesperado. Inténtalo de nuevo.");
    } finally {
      setCargando(false);
    }
  };

  const inputStyle = {
    background: "#0f1117",
    border: "1.5px solid #2d3142",
    color: "#f1f5f9",
  };

  return (
    <div className="ui-neon min-h-screen flex flex-col lg:flex-row" style={{ background: "transparent" }}>
      {/* El fondo de oleaje de toda la aplicación (diseño de neón, 7 nov 2026) */}
      <FondoOleaje />

      {/* Panel marketing — arriba en móvil, izquierda en desktop */}
      <div className={`w-full lg:w-1/2 ${searchParams.get("redirect") ? "hidden lg:flex" : "flex"} flex-col justify-between px-6 py-8 lg:p-12 relative overflow-hidden`}
        style={{ background: "linear-gradient(135deg, rgba(10,31,14,0.55) 0%, rgba(6,9,11,0.45) 70%)", borderRight: "1px solid rgba(163,230,53,0.1)" }}>

        {/* Glow de fondo */}
        <div className="absolute inset-0 pointer-events-none">
          <div style={{
            position: "absolute", top: "10%", left: "-5%", width: "70%", height: "60%",
            background: "radial-gradient(ellipse, rgba(34,197,94,0.08) 0%, transparent 70%)",
          }} />
        </div>

        <div className="relative z-10">
          <Link href="/" className="flex items-center gap-2 mb-6 lg:mb-10">
            <Image src="/icon-192.png" alt="Guzzi" width={28} height={28} style={{ borderRadius: "50%" }} />
            <span className="font-extrabold text-lg tracking-tight"><span style={{ color: "#f8fafc" }}>Buscay</span><span className="texto-neon">Curra</span></span>
          </Link>

          {/* Hero — siempre visible */}
          <h2 className="text-[28px] lg:text-5xl font-extrabold tracking-tight leading-[1.08] mb-3" style={{ color: "#f8fafc" }}>
            Deja de enviar CVs<br />
            <span className="texto-neon">al vacío.</span>
          </h2>
          <p className="text-sm mb-6" style={{ color: "#a7b3c6" }}>
            {`Guzzi es un agente de IA que busca ofertas, escribe una carta para cada empresa y envía tus candidaturas en ${NUM_PAISES} países. Tú das el visto bueno a cada envío.`}
          </p>

          {/* 3 puntos fuertes — siempre visibles */}
          <div className="space-y-3 mb-6">
            {[
              { Icon: Globe, titulo: `${NUM_PAISES} países, un solo agente`, desc: "Busca trabajo en España o emigra. Guzzi traduce tu CV a 6 idiomas y te explica cómo es el CV en cada país." },
              { Icon: Target, titulo: "Una carta para cada empresa", desc: "Guzzi escribe una carta distinta para cada empresa y te dice qué le falta a tu CV para cada oferta." },
              { Icon: Clock, titulo: "Enviado cuando toca", desc: "Tu candidatura sale en horario laboral, cuando de verdad se leen los correos." },
            ].map((p, i) => (
              <div key={p.titulo} className={`cristal tono-${["lima", "azul", "morado"][i]} flex items-start gap-3 p-3.5`}>
                <span className="icono-circulo" style={{ width: 40, height: 40 }} aria-hidden="true"><p.Icon size={19} /></span>
                <div>
                  <p className="text-sm font-semibold" style={{ color: "#f1f5f9" }}>{p.titulo}</p>
                  <p className="text-xs mt-0.5" style={{ color: "#a7b3c6" }}>{p.desc}</p>
                </div>
              </div>
            ))}
          </div>

          {/* Lo que hace BuscayCurra — solo en desktop. Antes era una tabla contra
              InfoJobs y LinkedIn: contamos lo nuestro sin hundir a nadie (19 oct 2026). */}
          <div className="hidden lg:block cristal tono-neutro overflow-hidden mb-6">
            <div className="px-4 py-2 text-[10px] font-bold"
              style={{ background: "rgba(163,230,53,0.08)", color: "#bef264" }}>
              Con BuscayCurra
            </div>
            {[
              { label: "Tu CV llega", nosotros: "Al correo de la empresa" },
              { label: "Quién aplica", nosotros: "Guzzi te ayuda" },
              { label: "Carta", nosotros: "Una para cada empresa" },
            ].map((row, i) => (
              <div key={row.label}
                className="px-4 py-2 grid grid-cols-2 gap-2 text-[11px] items-center"
                style={{ background: i % 2 === 0 ? "rgba(255,255,255,0.02)" : "transparent", borderTop: "1px solid rgba(148,163,184,0.1)" }}>
                <span style={{ color: "#94a3b8" }}>{row.label}</span>
                <span className="text-center font-semibold" style={{ color: "#22c55e" }}>✓ {row.nosotros}</span>
              </div>
            ))}
          </div>

          <div className="flex items-center gap-2 text-xs" style={{ color: "#6b7280" }}>
            <span className="w-1.5 h-1.5 rounded-full bg-green-500 animate-pulse inline-block" />
            {`Millones de ofertas · ${NUM_PAISES} países · Tú apruebas cada envío`}
          </div>
        </div>

        <div className="relative z-10 hidden lg:flex items-center justify-between mt-8">
          <p className="text-xs" style={{ color: "#8b98ad" }}>{`© ${new Date().getFullYear()} BuscayCurra · Sin permanencia · ${NUM_PAISES} países`}</p>
          <Link href="/empresas" className="text-xs hover:underline" style={{ color: "#6b7280" }}>
            ¿Eres empresa o recruiter? →
          </Link>
        </div>
      </div>

      {/* Panel derecho — formulario */}
      <div className="flex-1 flex flex-col items-center justify-center px-6 py-10"
        style={{ background: "transparent" }}>
        <div className="w-full max-w-sm">
          <div className="text-center mb-8">
            {/* Quien llega aquí desde un botón de la web suele no tener cuenta
                (18 oct 2026): se le ofrece crearla antes que la contraseña. */}
            {destinoSeguro(searchParams.get("redirect")) && (
              <Link href={`/auth/registro?destino=${encodeURIComponent(searchParams.get("redirect")!)}`}
                className="block rounded-xl p-4 mb-5 text-left"
                style={{ background: "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.3)" }}>
                <span className="block text-sm font-bold" style={{ color: "#f1f5f9" }}>¿Primera vez en BuscayCurra?</span>
                <span className="block text-xs mt-1" style={{ color: "#94a3b8" }}>Crea tu cuenta gratis en un minuto y te llevamos a lo que estabas viendo.</span>
                <span className="inline-block text-xs font-semibold mt-2" style={{ color: "#22c55e" }}>Crear cuenta gratis →</span>
              </Link>
            )}
            <div className="flex justify-center mb-4"><GuzziBrillo size={72} decorativo /></div>
            <h1 className="text-2xl font-extrabold tracking-tight" style={{ color: "#f8fafc" }}>Bienvenido de <span className="texto-neon">vuelta</span></h1>
            <p className="text-xs mt-1" style={{ color: "#a7b3c6" }}>Sigue tu búsqueda donde la dejaste</p>
          </div>

          <div className="card-game p-6">
            <form onSubmit={handleSubmit} className="space-y-4" noValidate>
              <div>
                <label htmlFor="email" className="block text-xs font-medium mb-1.5" style={{ color: "#94a3b8" }}>Email</label>
                <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)}
                  placeholder="tu@email.com" required autoComplete="email"
                  className="w-full rounded-lg px-3.5 py-2.5 text-sm focus:outline-none focus:ring-2 transition"
                  style={{ ...inputStyle, outline: "none" }} />
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="contrasena" className="text-xs font-medium" style={{ color: "#94a3b8" }}>Contraseña</label>
                  <Link href="/auth/recuperar" className="text-[11px] font-medium hover:underline" style={{ color: "#22c55e" }}>¿Olvidaste?</Link>
                </div>
                <div className="relative">
                  <input id="contrasena" type={verContrasena ? "text" : "password"} value={contrasena} onChange={(e) => setContrasena(e.target.value)}
                    placeholder="Tu contraseña" required autoComplete="current-password"
                    className="w-full rounded-lg px-3.5 py-2.5 pr-10 text-sm focus:outline-none focus:ring-2 transition"
                    style={inputStyle} />
                  <button type="button" onClick={() => setVerContrasena(v => !v)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 transition hover:opacity-80"
                    style={{ color: "#a7b3c6" }} tabIndex={-1} aria-label={verContrasena ? "Ocultar contraseña" : "Mostrar contraseña"}>
                    {verContrasena ? (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94"/>
                        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19"/>
                        <line x1="1" y1="1" x2="23" y2="23"/>
                      </svg>
                    ) : (
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/>
                        <circle cx="12" cy="12" r="3"/>
                      </svg>
                    )}
                  </button>
                </div>
              </div>

              {searchParams.get("confirmada") === "1" && !error && (
                <div className="rounded-lg px-3.5 py-2.5 text-xs" style={{ background: "rgba(34,197,94,0.08)", border: "1px solid rgba(34,197,94,0.2)", color: "#22c55e" }}>
                  ✅ Tu correo está confirmado. Entra con tu correo y contraseña para empezar.
                </div>
              )}

              {error && (
                <div className="rounded-lg px-3.5 py-2.5 text-xs" style={{ background: "rgba(239,68,68,0.08)", border: "1px solid rgba(239,68,68,0.2)", color: "#ef4444" }}>
                  {error}
                  {sinConfirmar && (
                    <div className="mt-2">
                      {reenvio === "hecho" ? (
                        <span style={{ color: "#22c55e" }}>Te hemos reenviado el email. Mira también el spam.</span>
                      ) : (
                        <button type="button" onClick={reenviarConfirmacion} disabled={reenvio === "enviando"}
                          className="font-semibold underline disabled:opacity-50" style={{ color: "#22c55e" }}>
                          {reenvio === "enviando" ? "Enviando…" : "Reenviármelo ahora"}
                        </button>
                      )}
                      {reenvio === "error" && <span className="block mt-1">No se pudo reenviar. Espera un minuto.</span>}
                    </div>
                  )}
                </div>
              )}

              <button type="submit" disabled={cargando || !email.trim() || !contrasena}
                className="btn-game w-full !py-2.5 text-sm disabled:opacity-50 disabled:cursor-not-allowed">
                {cargando ? "Entrando..." : "Entrar"}
              </button>
            </form>
          </div>

          <p className="text-center text-xs mt-5" style={{ color: "#a7b3c6" }}>
            ¿No tienes cuenta?{" "}
            <Link href="/auth/registro" className="font-semibold hover:underline" style={{ color: "#22c55e" }}>Regístrate gratis</Link>
          </p>
          {!iosNativo && (
            <p className="text-center text-xs mt-3">
              <Link href="/tutoriales" className="font-semibold hover:underline" style={{ color: "#22c55e" }}>
                ▶ Tutoriales en vídeo: cómo funciona en menos de un minuto
              </Link>
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  // useSearchParams necesita un límite de Suspense para no forzar el renderizado
  // dinámico de toda la página.
  return (
    <Suspense fallback={<div className="min-h-screen" style={{ background: "#0f1117" }} />}>
      <LoginPageInner />
    </Suspense>
  );
}
