/**
 * lib/job-search/ofertas-publicas.ts — Ofertas de los servicios públicos de
 * empleo españoles, sacadas de sus datos abiertos.
 *
 * POR QUÉ. El 8 oct 2026 España, el mercado principal, tenía 65.124 ofertas de
 * 2,8 millones, el 70 % de una sola fuente (Adzuna) y ninguna de los servicios
 * públicos de empleo. Estas son ofertas reales y revisadas por la
 * administración, con enlace oficial para inscribirse.
 *
 *   · Lanbide (Euskadi): JSONP en Windows-1252, 712 ofertas ese día.
 *   · SEF Murcia: JSON, 264 ofertas, con fecha de fin de plazo. Detrás de un
 *     control antirrobots desde fuera; desde el servidor responde.
 *   · Feina Activa (SOC, Cataluña), desde el 19 dic 2026: XML con 4.602 ofertas
 *     ese día, el 99 % con empresa y el 90 % con sueldo. Títulos en catalán.
 *   · ECYL (Castilla y León), desde el 19 dic 2026: JSON (CC BY 4.0) con 1.282
 *     ofertas, pero el conjunto sigue listando ofertas ya retiradas: 409 enlazan
 *     a datosabiertos.jcyl.es (404) y, de las de empleo.jcyl.es, 5 de 12 de una
 *     muestra daban 404, una del mismo día. Por eso se abre la ficha de cada una
 *     y se descarta la que no existe. HEAD no sirve: contesta 200 a las muertas.
 *
 * LO QUE NO SE HACE, A PROPÓSITO:
 *   · No se pone empresa si la fuente no dice quién contrata. Con la empresa
 *     vacía el proceso que deduce correos de empresa
 *     (scripts/vps/extract-emails-fast.sh) no las toca. Poner "vía Lanbide"
 *     habría acabado deduciendo un correo de Lanbide y mandándole CVs. De Feina
 *     Activa solo se guarda si es un nombre de verdad: ni "Oficina de Treball
 *     del SOC" ni "Empresa sector…" ni organismos públicos.
 *   · No se pone correo de contacto. El de Murcia es de una oficina del SEF y
 *     solo para quien está inscrito fuera de Murcia, poniendo el número de
 *     oferta y el DNI en el asunto. Nuestro envío automático no hace eso: se
 *     solicitan por su enlace oficial, y las instrucciones van en el texto.
 *
 * CADUCIDAD. Lo que la fuente ya no publica se desactiva al sincronizar, pero
 * solo si la fuente respondió bien y con un número razonable de ofertas: un día
 * de caída no puede vaciar Euskadi.
 */
import { getPool } from "@/lib/db";
import { decodificar, tituloLegible } from "@/lib/cursos/plazas/fuentes";
import { detectCategoria } from "@/lib/job-search/sync-worker";

export type FuenteOfertas = "lanbide" | "sef-murcia" | "feina-activa" | "ecyl";

export interface OfertaPublica {
  id: string;
  sourceName: string;
  titulo: string;
  descripcion: string;
  ciudad: string | null;
  provincia: string | null;
  url: string;
  publicada: Date | null;
  /** Fin de plazo; si la fuente no lo da, null y se pone uno prudente al guardar. */
  caduca: Date | null;
  /** Solo si la fuente dice de verdad quién contrata. */
  empresa?: string | null;
  salario?: string | null;
}

const FUENTES: Record<FuenteOfertas, { url: string; sourceName: string; minimo: number }> = {
  lanbide: {
    // 10 dic 2026: apps.lanbide.euskadi.net dejó de contestar el 3 dic; el mismo servicio sigue aquí
    url: "https://web.lanbide.eus/apps/OF_OFERTAS_ODE_JSON",
    sourceName: "LANBIDE",
    minimo: 100,
  },
  "sef-murcia": {
    url: "https://sefapps.carm.es/sefApps/rest/ofertas/ofertas",
    sourceName: "SEF_MURCIA",
    minimo: 40,
  },
  "feina-activa": {
    url: "https://feinaactiva.gencat.cat/api/offers/offers-xml",
    sourceName: "FEINA_ACTIVA",
    minimo: 1000,
  },
  ecyl: {
    url: "https://analisis.datosabiertos.jcyl.es/api/explore/v2.1/catalog/datasets/ofertas-de-empleo/exports/json/?lang=es&timezone=Europe%2FMadrid",
    sourceName: "ECYL",
    minimo: 150,
  },
};

export const TODAS_LAS_FUENTES_OFERTAS = Object.keys(FUENTES) as FuenteOfertas[];

function limpio(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).replace(/\s+/g, " ").trim();
  return s && s !== "null" ? s : null;
}

/** dd/mm/aaaa → Date (a medianoche UTC), o null si no es una fecha válida. */
export function fechaDMA(v: unknown, finDelDia = false): Date | null {
  const m = String(v ?? "").match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})/);
  if (!m) return null;
  const f = new Date(Date.UTC(+m[3], +m[2] - 1, +m[1], finDelDia ? 23 : 0, finDelDia ? 59 : 0));
  return f.getUTCMonth() === +m[2] - 1 ? f : null;
}

/** HTML de la fuente a texto con saltos de línea, sin etiquetas. */
export function htmlATexto(html: string | null | undefined): string {
  return (html ?? "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|li|div)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function capitalizarLugar(s: string | null): string | null {
  if (!s) return null;
  return s.toLocaleLowerCase("es").replace(/(^|[\s/(-])(\p{L})/gu, (_, a, b) => a + b.toLocaleUpperCase("es"));
}

export function leerLanbide(texto: string): OfertaPublica[] {
  const filas = JSON.parse(texto.trim().replace(/^[\w$]+\(/, "").replace(/\);?\s*$/, "")) as Record<string, string>[];
  return filas.flatMap(r => {
    const codigo = limpio(r.codigo);
    const titulo = limpio(r.desEmpleo);
    const url = limpio(r.url);
    if (!codigo || !titulo || !url?.startsWith("https://")) return [];
    return [{
      id: `lanbide-${codigo}`,
      sourceName: FUENTES.lanbide.sourceName,
      titulo: tituloLegible(titulo),
      descripcion: limpio(r.desPuesto) ?? "",
      ciudad: capitalizarLugar(limpio(r.municipio)),
      provincia: capitalizarLugar(limpio(r.provincia)),
      url,
      publicada: fechaDMA(r.fecPub),
      caduca: null,
    }];
  });
}

export function leerSefMurcia(texto: string): OfertaPublica[] {
  const filas = JSON.parse(texto) as any[];
  return filas.flatMap(r => {
    const codigo = limpio(r.numeroOferta);
    const titulo = limpio(r.descripcion);
    const url = limpio(r.urlDetalles);
    if (!codigo || !titulo) return [];
    return [{
      id: `sef-murcia-${codigo}`,
      sourceName: FUENTES["sef-murcia"].sourceName,
      titulo: tituloLegible(titulo),
      descripcion: htmlATexto(r.adicionales),
      ciudad: capitalizarLugar(limpio(r.municipio?.municipio)),
      provincia: capitalizarLugar(limpio(r.municipio?.provincia?.provincia)),
      url: url && /^https?:\/\//.test(url) ? url : "https://www.sefcarm.es/",
      publicada: fechaDMA(r.fechaDeInicio),
      caduca: fechaDMA(r.fechaDeFin, true),
    }];
  });
}

/** Un campo de un bloque XML, con las entidades (&apos; &#233;…) ya convertidas. */
function campoXml(bloque: string, etiqueta: string): string | null {
  const m = bloque.match(new RegExp(`<${etiqueta}>([\\s\\S]*?)</${etiqueta}>`));
  if (!m) return null;
  return limpio(m[1]
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(+d))
    .replace(/&apos;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&"));
}

/**
 * Nombres que no son quien contrata: la oficina del SOC (789 ofertas el 19 dic
 * 2026), las anónimas ("Empresa sector climatització", 711) y los organismos
 * públicos. Con ellos el extractor de correos buscaría el de la administración.
 */
const NO_ES_EMPRESA = /^(oficina de treball|empresa\b|important\b|entitat\b|entidad\b|centre de formaci|generalitat|ajuntament|ayuntamiento|consell comarcal|diputaci|departament\b|servei p[úu]blic|soc\b)/i;

/** Sueldo de Feina Activa (bruto): por debajo de 6.000 es al mes. */
function sueldo(min: string | null, max: string | null): string | null {
  const n = [Number(min), Number(max)].filter(x => Number.isFinite(x) && x > 0);
  if (!n.length) return null;
  const bajo = Math.min(...n), alto = Math.max(...n);
  const unidad = alto > 6000 ? "€/año" : "€/mes";
  return bajo === alto ? `${bajo} ${unidad}` : `${bajo} - ${alto} ${unidad}`;
}

export function leerFeinaActiva(texto: string): OfertaPublica[] {
  return texto.split("<ad>").slice(1).flatMap(ad => {
    const codigo = campoXml(ad, "id");
    const titulo = campoXml(ad, "title");
    const url = campoXml(ad, "url");
    // Código postal español: fuera quedan las de Andorra, Países Bajos…
    if (!codigo || !titulo || !url?.startsWith("https://") || !/^\d{5}$/.test(campoXml(ad, "postcode") ?? "")) return [];
    const empresa = campoXml(ad, "company");
    const detalles = ([
      ["Experiencia", campoXml(ad, "experience")],
      ["Requisitos", campoXml(ad, "requirements")],
      ["Estudios", campoXml(ad, "studies")],
      ["Contrato", campoXml(ad, "contract")],
      ["Jornada", campoXml(ad, "workingHours")],
    ] as const).filter(([, v]) => v).map(([k, v]) => `${k}: ${v}`);
    return [{
      id: `feina-activa-${codigo}`,
      sourceName: FUENTES["feina-activa"].sourceName,
      titulo: tituloLegible(titulo),
      descripcion: [campoXml(ad, "content"), ...detalles].filter(Boolean).join("\n"),
      ciudad: capitalizarLugar(campoXml(ad, "city")),
      provincia: capitalizarLugar(campoXml(ad, "region")),
      url,
      publicada: fechaDMA(campoXml(ad, "date")),
      caduca: null,
      empresa: empresa && !NO_ES_EMPRESA.test(empresa) ? empresa : null,
      salario: sueldo(campoXml(ad, "salaryMin"), campoXml(ad, "salaryMax")),
    }];
  });
}

export function leerEcyl(texto: string): OfertaPublica[] {
  const filas = JSON.parse(texto) as Record<string, any>[];
  return filas.flatMap(r => {
    const codigo = limpio(r.identificador);
    const titulo = limpio(r.titulo);
    const url = limpio(r.enlace_al_contenido);
    const provincia = limpio(r.provincia);
    // "Otra": fuera de Castilla y León y sin localidad; la mitad son de la red EURES, que ya entra aparte.
    if (!codigo || !titulo || !url?.startsWith("https://") || !provincia || provincia === "Otra") return [];
    const f = String(r.fecha_publicacion ?? "").match(/^(\d{4})-(\d{2})-(\d{2})/);
    return [{
      id: `ecyl-${codigo}`,
      sourceName: FUENTES.ecyl.sourceName,
      titulo: tituloLegible(titulo),
      descripcion: htmlATexto(r.descripcion),
      ciudad: limpio(r.localidad_asset0),
      provincia,
      url,
      publicada: f ? new Date(Date.UTC(+f[1], +f[2] - 1, +f[3])) : null,
      caduca: null,
    }];
  });
}

const LECTORES: Record<FuenteOfertas, (t: string) => OfertaPublica[]> = {
  lanbide: leerLanbide,
  "sef-murcia": leerSefMurcia,
  "feina-activa": leerFeinaActiva,
  ecyl: leerEcyl,
};

const AGENTE = "BuscayCurra/1.0 (+https://buscaycurra.es; datos abiertos de empleo)";

/** ¿Sigue publicada? Solo un 404 o 410 claro la descarta: si la web no contesta, se queda. */
async function fichaPublicada(url: string): Promise<boolean> {
  try {
    const res = await fetch(url, { headers: { "User-Agent": AGENTE }, signal: AbortSignal.timeout(20_000), cache: "no-store" });
    await res.body?.cancel();
    return res.status !== 404 && res.status !== 410;
  } catch {
    return true;
  }
}

/** Abre la ficha de cada oferta, unas pocas a la vez, y deja solo las que existen. */
export async function soloPublicadas(ofertas: OfertaPublica[], aLaVez = 6,
  comprobar: (url: string) => Promise<boolean> = fichaPublicada): Promise<OfertaPublica[]> {
  const vivas: boolean[] = [];
  let siguiente = 0;
  await Promise.all(Array.from({ length: aLaVez }, async () => {
    while (siguiente < ofertas.length) {
      const i = siguiente++;
      vivas[i] = await comprobar(ofertas[i].url);
    }
  }));
  return ofertas.filter((_, i) => vivas[i]);
}

export async function descargarOfertas(fuente: FuenteOfertas): Promise<OfertaPublica[]> {
  const res = await fetch(FUENTES[fuente].url, {
    headers: { "User-Agent": AGENTE },
    signal: AbortSignal.timeout(90_000),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`${fuente}: HTTP ${res.status}`);
  const texto = decodificar(new Uint8Array(await res.arrayBuffer()));
  // Feina Activa es XML: ahí "<" al principio es lo normal.
  if (fuente !== "feina-activa" && /^\s*</.test(texto)) throw new Error(`${fuente}: devolvió una página en vez de datos (¿control antirrobots?)`);
  if (fuente === "feina-activa" && !/^\s*(<\?xml[^>]*>\s*)?<ofertes>/.test(texto)) throw new Error(`${fuente}: no devolvió el XML de ofertas`);
  const ofertas = LECTORES[fuente](texto);
  const vistos = new Set<string>();
  const unicas = ofertas.filter(o => (vistos.has(o.id) ? false : (vistos.add(o.id), true)));
  return fuente === "ecyl" ? soloPublicadas(unicas) : unicas;
}

/** Días que se da por viva una oferta sin fecha de fin, si deja de sincronizarse. */
const VIDA_SIN_PLAZO_DIAS = 30;

/**
 * La base corta cada orden a los 15 s (lib/db.ts). El 19 dic a las 07:15 UTC, con otra
 * sincronización a la vez, una oferta de Feina Activa se pasó y se paró todo: 3.206 se
 * quedaron sin actualizar. Si la cortan (57014), o por un bloqueo (40P01, 55P03), se
 * reintenta con pausa; si aun así no entra, se sigue con las demás.
 */
const REINTENTABLES = new Set(["57014", "40P01", "55P03"]);
async function conReintentos<T>(hacer: () => Promise<T>, veces = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await hacer(); } catch (e) {
      if (i >= veces || !REINTENTABLES.has((e as { code?: string }).code ?? "")) throw e;
      await new Promise((ok) => setTimeout(ok, 5000 * i));
    }
  }
}
/** Si la base va tan mal que fallan más que estas, se para (y lo dice). */
const MAX_SIN_GUARDAR = 50;

export async function guardarOfertas(fuente: FuenteOfertas, ofertas: OfertaPublica[], inicio: Date): Promise<{
  guardadas: number; nuevas: number; retiradas: number; retiradaOmitida: boolean; fallidas: number;
}> {
  const pool = getPool();
  let nuevas = 0;
  let fallidas = 0;
  for (const o of ofertas) {
    const caduca = o.caduca ?? new Date(inicio.getTime() + VIDA_SIN_PLAZO_DIAS * 86400000);
    let rows: { es_nueva: boolean }[];
    try {
      ({ rows } = await conReintentos(() => pool.query<{ es_nueva: boolean }>(
      `INSERT INTO "JobListing" (id, title, company, description, sector, city, province, "sourceUrl", "sourceName",
                                 "isActive", "scrapedAt", "createdAt", "updatedAt", "expiresAt", country, categoria, salary)
       VALUES ($1, $2, $12, $3, 'OTRO'::"JobSector", $4, $5, $6, $7, true, $8::timestamptz,
               COALESCE($9::timestamptz, $8::timestamptz), $8::timestamptz, $10::timestamptz, 'es', $11, $13)
       ON CONFLICT (id) DO UPDATE SET
         title = EXCLUDED.title, company = EXCLUDED.company, description = EXCLUDED.description, city = EXCLUDED.city,
         province = EXCLUDED.province, "sourceUrl" = EXCLUDED."sourceUrl", "isActive" = true, salary = EXCLUDED.salary,
         "scrapedAt" = EXCLUDED."scrapedAt", "updatedAt" = EXCLUDED."updatedAt", "expiresAt" = EXCLUDED."expiresAt",
         categoria = COALESCE("JobListing".categoria, EXCLUDED.categoria)
       RETURNING (xmax = 0) AS es_nueva`,
      [o.id, o.titulo, o.descripcion.slice(0, 8000), o.ciudad, o.provincia, o.url, o.sourceName, inicio,
       o.publicada, caduca, detectCategoria(o.titulo), (o.empresa ?? "").slice(0, 200), o.salario ?? null]
      )));
    } catch (e) {
      fallidas++;
      if (fallidas === 1) console.error(`[ofertas-publicas] ${fuente}: no se guardó ${o.id}:`, (e as Error).message);
      if (fallidas > MAX_SIN_GUARDAR) throw new Error(`${fuente}: más de ${MAX_SIN_GUARDAR} ofertas sin guardar (${(e as Error).message})`);
      continue;
    }
    if (rows[0]?.es_nueva) nuevas++;
  }
  const guardadas = ofertas.length - fallidas;

  // Solo se retira lo que ya no publica una fuente que ha respondido entera, y si se han
  // guardado todas: una que no entró no se ha refrescado y se retiraría sin motivo.
  if (ofertas.length < FUENTES[fuente].minimo || fallidas > 0) {
    return { guardadas, nuevas, retiradas: 0, retiradaOmitida: true, fallidas };
  }
  const { rowCount } = await conReintentos(() => pool.query(
    `UPDATE "JobListing" SET "isActive" = false, "updatedAt" = NOW()
      WHERE "sourceName" = $1 AND "isActive" AND "scrapedAt" < $2::timestamptz`,
    [FUENTES[fuente].sourceName, inicio]
  ));
  return { guardadas, nuevas, retiradas: rowCount ?? 0, retiradaOmitida: false, fallidas };
}
