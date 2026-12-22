import Link from "next/link";
import LogoGusano from "@/components/LogoGusano";
import { Target, Bot, MapPin, Banknote, Zap, RefreshCw, Star, Check, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import { LIMITES_EMPRESA } from "@/lib/plan-limits";
import FondoOleaje from "@/components/FondoOleaje";

// Cuánto incluye (4 nov 2026): cupo de candidatos al mes y personas con
// acceso. Sale de lib/plan-limits.ts, lo mismo que aplica el servidor.
//
// PLAN EMPRESA + VERIFICACIÓN (17 dic 2026, Michel). Ver candidatos es para
// empresas, ETT y agencias de colocación que verificamos con su NIF
// (/empresas/alta) y que tienen el Plan Empresa (49,99 €/mes); pagar, por sí
// solo, no da acceso. Antes (21 nov) era gratis para las verificadas. El cupo
// del mes queda como freno contra quien quiera copiar la base.
const CANDIDATOS_MES = LIMITES_EMPRESA.candidatosMes;
const PERSONAS = LIMITES_EMPRESA.usuarios;

// Esta pagina no consulta la base de datos ni una sola vez: es una landing con
// texto fijo. Estaba en force-dynamic, o sea que el servidor la renderizaba
// entera en cada visita para no leer nada. Ahora se sirve de cache.
export const revalidate = 3600;

export const metadata: Metadata = {
  title: "Para Empresas — BuscayCurra | Accede a talento activo",
  description:
    "Encuentra a gente que busca trabajo y ha pedido que las empresas la encuentren: nombre, contacto y CV completo. Para empresas, ETT y agencias de colocación verificadas, con el Plan Empresa.",
  openGraph: {
    title: "BuscayCurra para Empresas — Talento real, sin intermediarios",
    description:
      "Candidatos que han pedido que les encuentren, con su CV completo y contacto directo. Para empresas verificadas.",
    url: "https://buscaycurra.es/empresas",
    type: "website",
  },
};

// LO QUE SE PROMETE ES LO QUE HAY (17 oct 2026). Aquí se anunciaban alertas
// de nuevos candidatos, una API, exportar contactos, "soporte 24/7", "nuevos
// candidatos cada día" y precios de InfoJobs y LinkedIn sin fuente. Nada de
// eso existía o se podía demostrar, y a una empresa que paga no se le puede
// vender así (Ley de Competencia Desleal: actos de engaño y publicidad
// comparativa que no se puede comprobar). Si algo de eso llega a existir, se
// vuelve a anunciar.
const VENTAJAS: { Icon: LucideIcon; titulo: string; desc: string }[] = [
  {
    Icon: Target,
    titulo: "Gente que quiere que la encuentren",
    desc: "Solo aparece quien ha activado «Visible para empresas» en su CV. Te escribe alguien que ha pedido que le escribas.",
  },
  {
    Icon: Bot,
    titulo: "CV completos y ordenados",
    desc: "Todos los CV están hechos con el mismo editor: experiencia, formación, aptitudes e idiomas, fáciles de comparar.",
  },
  {
    Icon: MapPin,
    titulo: "Busca por ciudad y perfil",
    desc: "Escribe la ciudad y lo que buscas (camarero, carretillero, administrativo…) y te salen los que encajan.",
  },
  {
    Icon: Banknote,
    titulo: "Plan Empresa: 49,99 €/mes",
    desc: `Sin permanencia ni coste por oferta o por contacto, para hasta ${PERSONAS} personas de tu empresa. Antes comprobamos vuestro NIF y os mandamos un código.`,
  },
  {
    Icon: Zap,
    titulo: "Los mejores, primero",
    desc: "Salen antes los que tienen cartas de recomendación confirmadas por quien las firmó y el CV completo y al día. Solo cuentan hechos comprobables: ninguna IA juzga a nadie.",
  },
  {
    Icon: RefreshCw,
    titulo: "Ofertas sin coste",
    desc: "Mándanos tu oferta desde el formulario: la revisamos y te contestamos por correo.",
  },
];

// TESTIMONIOS RETIRADOS el 17 de agosto de 2026.
//
// Eran inventados: nombre, ciudad, oficio, cinco estrellas y cifras concretas
// ("lo mandé a 200 empresas y tuve respuesta de 47"). Con 51 usuarios
// registrados y ninguno de pago, no había de dónde sacarlos. Es el mismo
// problema que el "2.400+ personas encontraron trabajo" que ya se limpió, pero
// peor: aquello era una cifra, esto son personas que no existen.
//
// Se deja el array vacío a propósito, no se borra: cuando haya usuarios de
// verdad que quieran contar su caso, se rellena aquí y la sección reaparece
// sola. Lo que NO puede es volver a llenarse de invenciones.
const TESTIMONIOS: { nombre: string; ciudad?: string; puesto?: string; texto: string; empresa?: string; cargo?: string }[] = [];

const FAQ_EMPRESAS = [
  {
    q: "¿Cuánto cuesta?",
    a: "El Plan Empresa cuesta 49,99 €/mes, sin permanencia. Para ver a los candidatos, además, verificamos vuestra empresa: pagar, por sí solo, no da acceso. Mandarnos una oferta desde el formulario sigue siendo gratis.",
  },
  {
    q: "¿Cómo se verifica mi empresa?",
    a: "Te das de alta con el NIF y la razón social (y, si sois ETT o agencia de colocación, vuestro número de autorización). Lo comprobamos en los registros oficiales y os mandamos un código al correo de la empresa. Con el código, entráis.",
  },
  {
    q: "¿Necesito publicar una oferta para encontrar candidatos?",
    a: "No. Con la empresa verificada y el Plan Empresa, ves directamente a los candidatos que han activado «Visible para empresas», y los buscas por ciudad y perfil sin esperar a que te escriban.",
  },
  {
    q: "¿Por qué solo veo candidatos de mi sector?",
    a: "Porque cada empresa ve a los de los sectores con los que se dio de alta: así lo pide la protección de datos (solo lo que hace falta) y así los candidatos saben quién los ve. Las ETT y las agencias de colocación, que seleccionan para muchos sectores, ven todos.",
  },
  {
    q: "¿Qué datos de contacto tengo de cada candidato?",
    a: `Ves su nombre, su puntuación y su CV, y abres el email y el teléfono. Para proteger a los candidatos de quien quiera copiar la base, cada empresa abre hasta ${CANDIDATOS_MES} contactos nuevos al mes; uno que ya has abierto sigue abierto y no vuelve a contar.`,
  },
  {
    q: "¿Pueden usarlo varias personas de mi empresa?",
    a: `Sí, hasta ${PERSONAS} contándote a ti, cada una con su propia cuenta: nadie tiene que pasarse la contraseña. Las añades por su correo en «Tu equipo». El cupo de candidatos del mes es de toda la empresa.`,
  },
  {
    q: "¿Puedo publicar ofertas también?",
    a: "Sí, sin coste. Nos la mandas desde el formulario, la revisamos y te contestamos por correo.",
  },
  {
    q: "¿Cuántos candidatos hay?",
    a: "Los que han activado «Visible para empresas» en su CV. Solo los ven las empresas verificadas; antes de darte de alta puedes ver fichas de ejemplo en el portal de candidatos, para saber cómo los verás.",
  },
  {
    q: "¿Funcionáis solo en España?",
    a: "Casi todos los candidatos están en España, y hay algunos de otros países.",
  },
];


export default function EmpresasLandingPage() {
  return (
    <div className="min-h-screen" style={{ background: "#0f1117" }}>
      {/* El fondo de oleaje de toda la aplicación (diseño de neón, 8 nov 2026) */}
      <FondoOleaje />

      {/* Header */}
      <header className="barra-app sticky top-0 z-50" style={{ background: "rgba(6,9,11,0.84)", backdropFilter: "blur(16px)", WebkitBackdropFilter: "blur(16px)", borderBottom: "1px solid rgba(163,230,53,0.12)" }}>
        <div className="max-w-6xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <LogoGusano size={28} />
            <span className="font-extrabold text-[16px] tracking-tight hidden min-[380px]:inline"><span style={{ color: "#f8fafc" }}>Buscay</span><span className="texto-neon">Curra</span></span>
            <span className="hidden sm:inline text-xs px-2 py-0.5 rounded-full font-medium" style={{ background: "rgba(245,158,11,0.1)", color: "#f59e0b", border: "1px solid rgba(245,158,11,0.2)" }}>Para empresas</span>
          </Link>
          <div className="flex items-center gap-3">
            <Link href="/empresas/candidatos" className="text-sm font-medium transition hover:opacity-80 hidden sm:block" style={{ color: "#94a3b8" }}>
              Ver candidatos
            </Link>
            <Link href="/empresas/alta" className="whitespace-nowrap text-xs sm:text-sm font-bold px-3 sm:px-4 min-h-[40px] sm:min-h-[44px] inline-flex items-center rounded-full transition hover:opacity-90"
              style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)", color: "#0b1406" }}>
              Dar de alta mi empresa
            </Link>
          </div>
        </div>
      </header>

      <main>

        {/* Hero */}
        <section className="relative py-20 px-6 overflow-hidden">
          <div className="absolute inset-0" style={{ background: "radial-gradient(ellipse at 50% -10%, rgba(34,197,94,0.08) 0%, transparent 55%)" }} />
          <div className="max-w-4xl mx-auto text-center relative">

            <div className="flex justify-center mb-5">
              <span className="flex items-center gap-2 px-4 py-1.5 rounded-full text-[11px] font-medium"
                style={{ background: "rgba(163,230,53,0.1)", border: "1px solid rgba(163,230,53,0.35)", color: "#d9f99d" }}>
                <span className="w-1.5 h-1.5 rounded-full bg-current inline-block animate-pulse" />
                Solo empresas verificadas
              </span>
            </div>

            <h1 className="text-[40px] md:text-6xl font-extrabold leading-[1.05] mb-5 tracking-tight" style={{ color: "#f8fafc" }}>
              El talento que necesitas.<br />
              <span className="texto-neon">Sin intermediarios.</span>
            </h1>

            <p className="text-base md:text-lg mb-8 leading-relaxed max-w-2xl mx-auto" style={{ color: "#94a3b8" }}>
              Encuentra a gente que busca trabajo y <strong style={{ color: "#cbd5e1" }}>ha pedido que las empresas la encuentren</strong>.
              Búscalos por ciudad y perfil, mira su CV completo y contacta directo,
              sin intermediarios y sin coste por oferta.
            </p>

            <div className="flex flex-col sm:flex-row gap-3 justify-center mb-12">
              <Link href="/empresas/candidatos"
                className="text-center text-sm font-semibold min-h-[48px] inline-flex items-center justify-center px-10 rounded-full transition hover:opacity-90"
                style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)", color: "#0b1406" }}>
                Ver candidatos disponibles →
              </Link>
              <Link href="/empresas/publicar"
                className="text-center text-sm font-medium min-h-[48px] inline-flex items-center justify-center px-8 rounded-full transition hover:bg-white/[0.05]"
                style={{ border: "1px solid rgba(148,163,184,0.18)", color: "#94a3b8" }}>
                Mandar una oferta gratis
              </Link>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-center gap-8">
              {[
                // No se promete un numero de candidatos: seria mentir a
                // quien se da de alta para esto.
                { num: "49,99€", label: "Al mes, sin permanencia", color: "#22c55e" },
                { num: "NIF", label: "Comprobado en registros oficiales", color: "#f59e0b" },
                { num: "CV", label: "Completo y con contacto", color: "#a855f7" },
              ].map(s => (
                <div key={s.label} className="text-center">
                  <div className="text-2xl font-extrabold" style={{ color: s.color }}>{s.num}</div>
                  <div className="text-[11px]" style={{ color: "#8b98ad" }}>{s.label}</div>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Ventajas */}
        <section className="py-16 px-6">
          <div className="max-w-5xl mx-auto">
            <div className="text-center mb-12">
              <h2 className="text-2xl md:text-4xl font-extrabold tracking-tight mb-2" style={{ color: "#f8fafc" }}>Por qué las empresas eligen BuscayCurra</h2>
              <p className="text-sm" style={{ color: "#8b98ad" }}>Contratar no debería ser caro ni lento.</p>
            </div>
            <div className="grid md:grid-cols-3 gap-5">
              {VENTAJAS.map(v => (
                <div key={v.titulo} className="card-game p-6">
                  <span className="icono-circulo tono-lima mb-4" style={{ width: 52, height: 52 }} aria-hidden="true"><v.Icon size={24} strokeWidth={1.6} /></span>
                  <h3 className="text-sm font-bold mb-2" style={{ color: "#f1f5f9" }}>{v.titulo}</h3>
                  <p className="text-xs leading-relaxed" style={{ color: "#8b98ad" }}>{v.desc}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Testimonios: solo si los hay de verdad (el array está vacío a propósito) */}
        {TESTIMONIOS.length > 0 && (
        <section className="py-16 px-6" style={{ background: "transparent", borderTop: "1px solid rgba(163,230,53,0.1)" }}>
          <div className="max-w-5xl mx-auto">
            <h2 className="text-2xl md:text-4xl font-extrabold tracking-tight text-center mb-2" style={{ color: "#f8fafc" }}>Lo que dicen las empresas</h2>
            <p className="text-sm text-center mb-10" style={{ color: "#8b98ad" }}>Resultados reales de reclutadores que ya usan BuscayCurra</p>
            <div className="grid md:grid-cols-3 gap-5">
              {TESTIMONIOS.map(t => (
                <div key={t.nombre} className="cristal tono-neutro p-6 flex flex-col gap-4">
                  <div className="flex gap-0.5">{[1,2,3,4,5].map(i => <Star key={i} size={13} strokeWidth={0} fill="#f59e0b" />)}</div>
                  <p className="text-sm leading-relaxed flex-1" style={{ color: "#94a3b8" }}>"{t.texto}"</p>
                  <div>
                    <p className="text-xs font-semibold" style={{ color: "#f1f5f9" }}>{t.nombre}</p>
                    <p className="text-[10px] mt-0.5" style={{ color: "#8b98ad" }}>{t.cargo}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
        )}

        {/* Precios para empresas */}
        <section className="py-16 px-6">
          <div className="max-w-3xl mx-auto text-center">
            <h2 className="text-2xl md:text-4xl font-extrabold tracking-tight mb-2" style={{ color: "#f8fafc" }}>Plan Empresa. Solo para empresas de verdad.</h2>
            <p className="text-sm mb-10" style={{ color: "#8b98ad" }}>Comprobamos cada empresa antes de enseñarle un solo candidato</p>
            <div className="cristal tono-lima p-8" style={{ borderWidth: 2, borderColor: "rgba(163,230,53,0.5)" }}>
              <div className="flex items-baseline justify-center gap-1 mb-2">
                <span className="text-5xl font-black texto-neon">49,99€</span>
                <span className="text-sm" style={{ color: "#8b98ad" }}>/mes</span>
              </div>
              <p className="text-xs mb-6" style={{ color: "#8b98ad" }}>Sin permanencia · Alta con vuestro NIF y código al correo de la empresa</p>
              <div className="grid sm:grid-cols-2 gap-2 text-left mb-8">
                {[
                  "Los candidatos de tu sector, con nombre (ETT y agencias: todos)",
                  "Los mejores primero: referencias confirmadas y CV al día",
                  `Email, teléfono y CV completo de hasta ${CANDIDATOS_MES} nuevos al mes`,
                  `Hasta ${PERSONAS} personas de tu empresa, cada una con su cuenta`,
                  "Tu entrevista, con las preguntas habituales de tu sector",
                  "Mandarnos ofertas sin coste",
                ].map(item => (
                  <div key={item} className="flex items-center gap-2">
                    <Check size={11} strokeWidth={2.5} className="flex-shrink-0" style={{ color: "#22c55e" }} />
                    <span className="text-xs" style={{ color: "#94a3b8" }}>{item}</span>
                  </div>
                ))}
              </div>
              <Link href="/empresas/alta"
                className="block text-center text-sm font-bold min-h-[48px] flex items-center justify-center rounded-full transition hover:opacity-90"
                style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)", color: "#0b1406" }}>
                Dar de alta mi empresa →
              </Link>
            </div>
          </div>
        </section>

        {/* FAQ empresas */}
        <section className="py-16 px-6" style={{ borderTop: "1px solid rgba(163,230,53,0.1)" }}>
          <div className="max-w-2xl mx-auto">
            <h2 className="text-2xl md:text-4xl font-extrabold tracking-tight text-center mb-8" style={{ color: "#f8fafc" }}>Preguntas frecuentes</h2>
            <div className="space-y-3">
              {FAQ_EMPRESAS.map((faq, i) => (
                <details key={i} className="cristal tono-neutro overflow-hidden group" style={{ borderRadius: 16 }}>
                  <summary className="flex items-center justify-between px-5 min-h-[52px] py-3 cursor-pointer list-none">
                    <span className="text-sm font-medium" style={{ color: "#f1f5f9" }}>{faq.q}</span>
                    <span className="text-base ml-3 flex-shrink-0" style={{ color: "#bef264" }}>+</span>
                  </summary>
                  <div className="px-5 py-4" style={{ borderTop: "1px solid rgba(148,163,184,0.14)" }}>
                    <p className="text-sm leading-relaxed" style={{ color: "#94a3b8" }}>{faq.a}</p>
                  </div>
                </details>
              ))}
            </div>
            <div className="text-center mt-8">
              <p className="text-xs" style={{ color: "#8b98ad" }}>
                ¿Más preguntas? Escríbenos a{" "}
                <a href="mailto:empresas@buscaycurra.es" className="underline" style={{ color: "#22c55e" }}>
                  empresas@buscaycurra.es
                </a>
              </p>
            </div>
          </div>
        </section>

        {/* Para ETTs */}
        <section className="py-12 px-6">
          <div className="cristal tono-ambar max-w-4xl mx-auto p-6 sm:p-8 flex flex-col md:flex-row items-center gap-6">
            <div className="flex-1">
              <h2 className="text-xl font-extrabold tracking-tight mb-2" style={{ color: "#fcd34d" }}>¿Sois una ETT o una agencia de colocación?</h2>
              <p className="text-sm leading-relaxed" style={{ color: "#94a3b8" }}>
                Daos de alta con vuestro número de autorización o de agencia: lo comprobamos en el listado oficial.
                Veis a los candidatos de todos los sectores, los mejores primero, y abrís el contacto y el CV completo de hasta {CANDIDATOS_MES} nuevos al mes —{" "}
                <strong style={{ color: "#f1f5f9" }}>con el Plan Empresa, sin coste por candidato.</strong>
              </p>
            </div>
            <Link href="/empresas/alta"
              className="flex-shrink-0 text-sm font-semibold px-6 min-h-[48px] flex items-center justify-center rounded-full transition hover:opacity-90"
              style={{ background: "linear-gradient(180deg, #fcd34d, #f59e0b 60%, #d97706)", color: "#1c1003" }}>
              Dar de alta la ETT →
            </Link>
          </div>
        </section>

        {/* CTA final */}
        <section className="py-24 px-6 text-center">
          <div className="max-w-xl mx-auto">
            <h2 className="text-3xl md:text-5xl font-extrabold tracking-tight mb-3" style={{ color: "#f8fafc" }}>
              Empieza a contratar diferente
            </h2>
            <p className="text-sm mb-2" style={{ color: "#22c55e" }}>Candidatos reales que han pedido que les encuentren.</p>
            <p className="text-xs mb-8" style={{ color: "#8b98ad" }}>Mira cómo son las fichas antes de darte de alta.</p>
            <div className="flex flex-col sm:flex-row gap-3 justify-center">
              <Link href="/empresas/candidatos"
                className="text-sm font-semibold min-h-[48px] inline-flex items-center justify-center px-10 rounded-full transition hover:opacity-90"
                style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)", color: "#0b1406" }}>
                Ver cómo son las fichas →
              </Link>
              <Link href="/empresas/publicar"
                className="text-sm font-medium min-h-[48px] inline-flex items-center justify-center px-8 rounded-full transition hover:bg-white/[0.05]"
                style={{ border: "1px solid rgba(148,163,184,0.18)", color: "#94a3b8" }}>
                Mandar una oferta
              </Link>
            </div>
          </div>
        </section>

      </main>

      <footer className="py-6 px-6 text-center" style={{ background: "rgba(6,9,11,0.82)", borderTop: "1px solid rgba(163,230,53,0.1)" }}>
        <div className="flex flex-col sm:flex-row items-center justify-center gap-4 text-[11px]" style={{ color: "#8b98ad" }}>
          <Link href="/" className="hover:opacity-80">← Volver a BuscayCurra</Link>
          <span className="hidden sm:block">·</span>
          <Link href="/empresas/publicar" className="hover:opacity-80">Mandar una oferta gratis</Link>
          <span className="hidden sm:block">·</span>
          <Link href="/precios" className="hover:opacity-80">Planes y precios</Link>
        </div>
      </footer>
    </div>
  );
}
