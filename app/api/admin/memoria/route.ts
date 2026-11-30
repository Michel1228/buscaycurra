/**
 * /api/admin/memoria — Memoria del proceso de la web, en una línea.
 *
 * 30 nov 2026. El contenedor que se colgó el 27 nov llevaba 3,7 días en marcha
 * y había llegado a 1,7 GB. Desde el despliegue de ese día, el proceso de la
 * web pasa de 450 MB a ~800 MB y sigue subiendo unos 100 MB al día. docker
 * stats no dice si crece el montón de JavaScript (algo que se guarda y no se
 * suelta) o la memoria nativa. El vigilante del servidor
 * (scripts/vps/vigilante-app.sh) apunta esta línea en cada vuelta, así que no
 * toca la base: /api/admin/health cuenta todas las ofertas y tarda.
 */
import v8 from "node:v8";
import { NextRequest } from "next/server";
import { secretIguales } from "@/lib/secret-compare";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  if (!secretIguales(req.headers.get("x-admin-secret"), process.env.ADMIN_SECRET)) {
    return new Response("No autorizado", { status: 401 });
  }
  const m = process.memoryUsage();
  const h = v8.getHeapStatistics();
  const mb = (n: number) => Math.round(n / 1048576);
  const linea = `rss=${mb(m.rss)} heap=${mb(m.heapUsed)}/${mb(m.heapTotal)} externa=${mb(m.external)}`
    + ` buffers=${mb(m.arrayBuffers)} contextos=${h.number_of_native_contexts} sueltos=${h.number_of_detached_contexts}`;
  return new Response(linea + "\n", {
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" },
  });
}
