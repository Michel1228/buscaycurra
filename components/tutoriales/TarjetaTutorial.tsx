import type { Tutorial } from "@/lib/tutoriales";

/** Un tutorial con su vídeo: portada hasta que se pulsa (no descarga nada antes). */
export default function Tarjeta({ v, grande = false }: { v: Tutorial; grande?: boolean }) {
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
