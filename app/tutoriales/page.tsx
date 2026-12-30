import type { Metadata } from "next";
import Link from "next/link";
import LogoGusano from "@/components/LogoGusano";
import FondoOleaje from "@/components/FondoOleaje";
import PublicFooter from "@/components/PublicFooter";
import Tarjeta from "@/components/tutoriales/TarjetaTutorial";
import { TUTORIAL_GENERAL, TUTORIALES_CANDIDATOS, TUTORIALES_EMPRESAS } from "@/lib/tutoriales";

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
          <Tarjeta v={TUTORIAL_GENERAL} grande />
        </section>

        <section className="mb-14" aria-labelledby="t-candidatos">
          <h2 id="t-candidatos" className="text-xl font-bold mb-5" style={{ color: "#f1f5f9" }}>Si buscas trabajo</h2>
          <div className="grid sm:grid-cols-3 gap-5">
            {TUTORIALES_CANDIDATOS.map((v) => <Tarjeta key={v.id} v={v} />)}
          </div>
        </section>

        <section className="mb-14" aria-labelledby="t-empresas">
          <h2 id="t-empresas" className="text-xl font-bold mb-5" style={{ color: "#f1f5f9" }}>Si tienes una empresa</h2>
          <div className="grid sm:grid-cols-3 gap-5">
            {TUTORIALES_EMPRESAS.map((v) => <Tarjeta key={v.id} v={v} />)}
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
