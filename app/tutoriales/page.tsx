import type { Metadata } from "next";
import Link from "next/link";
import LogoGusano from "@/components/LogoGusano";
import FondoOleaje from "@/components/FondoOleaje";
import PublicFooter from "@/components/PublicFooter";

/**
 * /tutoriales — Cómo se usa BuscayCurra, en vídeos cortos con la voz de Guzzi (18 dic 2026).
 *
 * Michel: «créate unos cuantos vídeos y súbelos ahí para que la gente lo coja de
 * referencia y sepa cómo funciona todo… que no sean largos: los prácticos que
 * sean prácticos, y luego uno general». Grabados en la web de pruebas con
 * cuentas inventadas (Escritorio\Tutoriales BuscayCurra); no sale ningún dato
 * de nadie. Los vídeos están en public/tutoriales/<id>.mp4 con su portada .jpg.
 */

export const metadata: Metadata = {
  title: "Tutoriales — BuscayCurra | Cómo se usa, en vídeos de menos de un minuto",
  description: "Haz tu CV, habla con Guzzi, ensaya tu entrevista o encuentra candidatos para tu empresa: vídeos cortos que lo enseñan paso a paso.",
};

type Video = { id: string; titulo: string; desc: string; dur: string; etiqueta?: string };

const GENERAL: Video = {
  id: "quienes-somos", dur: "48 s",
  titulo: "BuscayCurra en un minuto",
  desc: "Quiénes somos, qué hace Guzzi por ti y cómo empezar.",
};

const CANDIDATOS: Video[] = [
  { id: "cv-en-un-minuto", dur: "33 s", titulo: "Tu CV en un minuto", desc: "Rellenas tus datos, eliges plantilla y color, y listo para mandar." },
  { id: "habla-con-guzzi", dur: "45 s", etiqueta: "Nuevo", titulo: "Habla con Guzzi: escríbele o llámale",
    desc: "Pídele ofertas por escrito o llámale y habla con él en directo, con silenciar y colgar. La llamada la estamos abriendo poco a poco." },
  { id: "ensaya-tu-entrevista", dur: "33 s", titulo: "Ensaya tu entrevista", desc: "Preguntas de tu sector, contestas hablando o escribiendo y te dice qué pulir." },
];

const EMPRESAS: Video[] = [
  { id: "empresas-candidatos", dur: "47 s", titulo: "Encuentra a tu próximo empleado", desc: "Candidatos de tu sector por ciudad y perfil, con su CV y su contacto, y tu propia entrevista." },
];

function Tarjeta({ v, grande = false }: { v: Video; grande?: boolean }) {
  return (
    <article className={`cristal tono-lima p-3 flex flex-col ${grande ? "sm:flex-row sm:items-center sm:gap-6" : ""}`}>
      <video
        src={`/tutoriales/${v.id}.mp4`}
        poster={`/tutoriales/${v.id}.jpg`}
        controls
        playsInline
        preload="none"
        className={`rounded-xl w-full bg-black ${grande ? "sm:w-[260px]" : ""}`}
        style={{ aspectRatio: "720 / 1758" }}
        aria-label={v.titulo}
      />
      <div className="px-1 pt-3 sm:pt-0">
        <div className="flex items-center gap-2 mb-1">
          <h3 className={`${grande ? "text-xl" : "text-base"} font-bold`} style={{ color: "#f1f5f9" }}>{v.titulo}</h3>
          {v.etiqueta && (
            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full" style={{ background: "rgba(163,230,53,0.15)", color: "#d9f99d", border: "1px solid rgba(163,230,53,0.4)" }}>
              {v.etiqueta}
            </span>
          )}
        </div>
        <p className="text-sm leading-relaxed" style={{ color: "#94a3b8" }}>{v.desc}</p>
        <p className="text-xs mt-1.5" style={{ color: "#64748b" }}>{v.dur}</p>
      </div>
    </article>
  );
}

export default function TutorialesPage() {
  return (
    <div className="min-h-screen" style={{ background: "#0f1117" }}>
      <FondoOleaje />
      <header className="sticky top-0 z-50"
        style={{ background: "rgba(6,9,11,0.82)", borderBottom: "1px solid rgba(163,230,53,0.12)", backdropFilter: "blur(10px)" }}>
        <div className="max-w-4xl mx-auto px-6 h-14 flex items-center justify-between">
          <Link href="/" className="flex items-center gap-2.5">
            <LogoGusano size={26} />
            <span className="font-extrabold text-sm"><span style={{ color: "#f8fafc" }}>Buscay</span><span className="texto-neon">Curra</span></span>
          </Link>
          <Link href="/auth/registro" className="text-sm font-semibold px-4 py-2 rounded-full"
            style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)", color: "#0b1406" }}>
            Empezar gratis
          </Link>
        </div>
      </header>

      <main className="relative z-10 max-w-4xl mx-auto px-6 py-14">
        <div className="text-center mb-12">
          <h1 className="text-4xl md:text-5xl font-extrabold tracking-tight leading-[1.08] mb-4" style={{ color: "#f8fafc" }}>
            Cómo se usa, <span className="texto-neon">en vídeo</span>
          </h1>
          <p className="text-base leading-relaxed max-w-xl mx-auto" style={{ color: "#94a3b8" }}>
            Vídeos cortos con la voz de Guzzi. Menos de un minuto cada uno, y al acabar ya sabes hacerlo.
          </p>
        </div>

        <section className="mb-14" aria-labelledby="t-general">
          <h2 id="t-general" className="sr-only">BuscayCurra en un minuto</h2>
          <Tarjeta v={GENERAL} grande />
        </section>

        <section className="mb-14" aria-labelledby="t-candidatos">
          <h2 id="t-candidatos" className="text-xl font-bold mb-5" style={{ color: "#f1f5f9" }}>Si buscas trabajo</h2>
          <div className="grid sm:grid-cols-3 gap-5">
            {CANDIDATOS.map((v) => <Tarjeta key={v.id} v={v} />)}
          </div>
        </section>

        <section className="mb-14" aria-labelledby="t-empresas">
          <h2 id="t-empresas" className="text-xl font-bold mb-5" style={{ color: "#f1f5f9" }}>Si tienes una empresa</h2>
          <div className="grid sm:grid-cols-3 gap-5">
            {EMPRESAS.map((v) => <Tarjeta key={v.id} v={v} />)}
          </div>
          <p className="text-sm mt-5" style={{ color: "#94a3b8" }}>
            Ver candidatos es del <Link href="/empresas" className="underline" style={{ color: "#bef264" }}>Plan Empresa</Link>, con la empresa verificada.
          </p>
        </section>

        <div className="text-center">
          <Link href="/auth/registro" className="inline-flex items-center justify-center min-h-[48px] text-sm font-semibold px-8 rounded-full"
            style={{ background: "linear-gradient(180deg, #d9f99d, #a3e635 55%, #84cc16)", color: "#0b1406" }}>
            Empezar gratis
          </Link>
        </div>
      </main>
      <PublicFooter />
    </div>
  );
}
