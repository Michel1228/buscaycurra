/**
 * lib/job-search/ofertas-parecidas.ts — Ofertas de lo mismo en la misma ciudad.
 *
 * Para la ficha pública de oferta (/empleo/oferta/[id]) y las páginas
 * /empleo/[puesto]/[ciudad] (18 oct 2026). Casi todas las visitas de Google
 * entran por una ficha de oferta (Search Console, 3 meses: 1.000 páginas
 * distintas), y a quien buscaba "empleo Gijón" no se le enseñaba ninguna más.
 *
 * La ciudad primero y sin tildes (usa el índice idx_joblisting_city_unaccent_trgm,
 * por eso el translate() es idéntico al del índice), y solo sobre esas el puesto
 * en el título. Antes /empleo/[puesto]/[ciudad] buscaba en la descripción de 3
 * millones de ofertas: tardaba tanto que la página decía "0 ofertas" incluso
 * para camarero en Madrid (232 de verdad).
 *
 * LOS RASTREADORES (7 nov 2026). Applebot, Bingbot, Googlebot y otros abren
 * unas 4.500 fichas por hora, y cada una lanzaba esta consulta. Se medían 10 a
 * la vez, de hasta 10 s cada una, y la aplicación solo tiene 10 conexiones con
 * la base: el buscador de la app esperaba turno detrás de ellas. Era porque
 * cada ficha leía del disco TODAS las ofertas de su ciudad (Madrid: 32.263
 * ofertas, 27.427 páginas, 7,6 s) aunque solo enseña cinco. Ahora:
 *   - El puesto en la ciudad va en su propia consulta, que cruza los índices
 *     de ciudad y de título y lee solo esas.
 *   - Lo de la ciudad entera (cuántas hay y las 30 últimas) solo hace falta
 *     cuando no hay ninguna del puesto, y se guarda por ciudad, no por ciudad
 *     y puesto: se calcula una vez para todas las fichas de esa ciudad.
 *   - Se guarda en Redis (6 horas entonces; un día desde el 27 nov, ver abajo),
 *     como mucho 3 cálculos a la vez y uno solo por clave: si llegan
 *     diez fichas de Madrid juntas, la ciudad se calcula una vez.
 *
 * LO QUE FALLA TAMBIÉN SE APUNTA (27 nov 2026). Era lo que más cortaba la base:
 * 2.217 consultas cortadas a los 15 s en 21 horas. Lo que fallaba no se
 * guardaba, así que la siguiente ficha de esa ciudad y ese puesto lo volvía a
 * intentar, y otra vez 15 s. Ahora se corta a los 8 s (es un recuadro, no la
 * ficha) y el fallo se apunta 12 horas: mientras, la ficha sale sin recuadro,
 * que es lo que ya pasaba, pero sin gastar la base. El aviso dice qué ciudad y
 * qué puesto, para ver cuáles son lentos.
 *
 * UN DÍA, NO SEIS HORAS (27 nov, tarde). En Redis había 20.849 combinaciones
 * de ciudad y puesto guardadas en 6 horas: unas 3.500 consultas a la hora,
 * casi todas de rastreadores, que vuelven a pasar cada día. Guardado un día, la
 * vuelta siguiente no repite la consulta. Cada una ocupa unos 2 KB.
 *
 * UNA FILA POR CIUDAD (30 nov 2026). Aun así se cortaban 1.600-2.000 al día:
 * en "JobListing" las ofertas de una ciudad están repartidas por toda la tabla
 * y cada consulta leía del disco miles de páginas sueltas (Christchurch +
 * "manager": 3.200, 4,4 s en calma). Ahora se busca en ofertas_por_ciudad, que
 * se rehace cada noche (scripts/vps/ofertas-por-ciudad.sql): cada ciudad es una
 * fila con sus ofertas vivas, así que leer una ciudad es leer una fila. De
 * "JobListing" solo se leen, por su clave, las que se enseñan, y se vuelve a
 * mirar que sigan vivas. La ciudad de esa tabla va sin tildes con el mismo
 * translate() que el buscador, y "ILIKE '%ciudad%'" encuentra lo mismo que antes.
 */
import { consultaConMargen } from "@/lib/consulta-guardada";
import { patronesDelCv, regexDePatrones, palabraPrincipal } from "@/lib/job-search/puestos-del-cv";
import { ciudadSinAlias } from "@/lib/job-search/ciudad-busqueda";
import { paisPorNombre } from "@/lib/paises";
import { get as cacheGet, set as cacheSet } from "@/lib/cache/redis-client";

const sinTildes = (t: string) => t.normalize("NFD").replace(/[̀-ͯ]/g, "");

/** "Gijón, Asturias" → "Gijon"; "la coruna" → "coruna" (la ciudad es "A Coruña"); "cdmx" → "Ciudad de Mexico". */
export function ciudadParaBuscar(ciudad: string): string {
  return sinTildes(ciudadSinAlias(ciudad.split(",")[0].replace(/\(.*?\)/g, "").trim())).trim().replace(/^(la|las|el|los|a|l')\s+/i, "").trim();
}

/** "Gijón" → "gijon", "dependiente" → "dependiente" (para /empleo/[puesto]/[ciudad]). */
export function slug(t: string): string {
  return sinTildes(t).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
}

export type OfertaCorta = {
  id: string;
  title: string;
  company: string | null;
  city: string | null;
  salary: string | null;
};

export interface Parecidas {
  /** Las del mismo puesto en la ciudad (sin la de la ficha). */
  ofertas: OfertaCorta[];
  /** Si no hay del puesto, las últimas de la ciudad. Si las hay, vacío. */
  deLaCiudad: OfertaCorta[];
  deEsePuesto: number;
  /** Cuántas hay en la ciudad. Solo se calcula si no hay del puesto; si no, 0. */
  enLaCiudad: number;
  puesto: string | null;
}

const DURACION = 24 * 3600;
const A_LA_VEZ = 3;
const ESPERA_MAXIMA_MS = 8000;
/** Lo más que puede tardar cada consulta: 8 s en el recuadro de la ficha. En
 * /empleo/[puesto]/[ciudad] es lo principal de la página (se guarda 6 h), y
 * ahí tiene los 15 s de siempre y no hace caso de la marca de fallo: con 8 s
 * salían 31 páginas vacías en 40 minutos (27 nov 2026). Si sale bien, lo deja
 * guardado también para las fichas. */
const TOPE_MS = 8000;
const TOPE_PRINCIPAL_MS = 15000;
/** Lo que dura apuntado un fallo, y la marca que lo apunta. */
const DURACION_FALLO = 12 * 3600;
const FALLO = "sin-dato";

// Turnos: como mucho A_LA_VEZ consultas de esto en marcha. El que termina le
// pasa su turno al primero que espera; el que espera más de 8 s se rinde (la
// ficha sale sin el recuadro, como cuando la consulta fallaba).
let enMarcha = 0;
const enEspera: Array<() => void> = [];
async function pedirTurno(): Promise<void> {
  if (enMarcha < A_LA_VEZ) { enMarcha++; return; }
  await new Promise<void>((seguir, rendirse) => {
    const entrar = () => { clearTimeout(reloj); seguir(); };
    const reloj = setTimeout(() => {
      const i = enEspera.indexOf(entrar);
      if (i >= 0) enEspera.splice(i, 1);
      rendirse(new Error("ofertas-parecidas: sin turno a tiempo"));
    }, ESPERA_MAXIMA_MS);
    enEspera.push(entrar);
  });
}
function soltarTurno(): void {
  const siguiente = enEspera.shift();
  if (siguiente) siguiente(); else enMarcha--;
}

// Lo que ya se está calculando: quien pida lo mismo espera a ese cálculo.
const calculando = new Map<string, Promise<unknown>>();
async function guardado<T>(clave: string, calcular: () => Promise<T>, principal = false): Promise<T> {
  const enRedis = await cacheGet(clave).catch(() => null);
  if (enRedis === FALLO && !principal) throw new Error("ofertas-parecidas: falló hace poco");
  if (enRedis && enRedis !== FALLO) {
    try { return JSON.parse(enRedis) as T; } catch { /* se calcula otra vez */ }
  }
  const yaEnCamino = calculando.get(clave);
  if (yaEnCamino) return yaEnCamino as Promise<T>;
  const calculo = (async () => {
    // Sin turno no se ha tocado la base: eso no se apunta como fallo.
    await pedirTurno();
    const inicio = Date.now();
    try {
      const datos = await calcular();
      await cacheSet(clave, datos as object, DURACION).catch(() => false);
      return datos;
    } catch (e) {
      await cacheSet(clave, FALLO, DURACION_FALLO).catch(() => false);
      console.error(`[ofertas-parecidas] ${clave} (${Date.now() - inicio} ms): ${(e as Error).message}`);
      throw e;
    } finally {
      soltarTurno();
    }
  })();
  calculando.set(clave, calculo);
  try {
    return await calculo;
  } finally {
    calculando.delete(clave);
  }
}

const VIVAS = `"isActive" AND ("expiresAt" > NOW() OR "expiresAt" IS NULL)`;

export async function ofertasParecidas(
  puestoOTitulo: string,
  ciudad: string | null | undefined,
  opciones: { excluirId?: string; limite?: number; principal?: boolean } = {}
): Promise<Parecidas | null> {
  const principal = !!opciones.principal;
  const tope = principal ? TOPE_PRINCIPAL_MS : TOPE_MS;
  if (!ciudad) return null;
  const c = ciudadParaBuscar(ciudad);
  if (c.length < 3) return null;
  // Muchas ofertas traen el país como ciudad ("Deutschland", "Bélgica"): eso no
  // es "en su ciudad" y la consulta recorría el país entero hasta cortarse
  // (27 nov 2026, en los avisos de abajo). Sin recuadro y sin tocar la base.
  if (paisPorNombre(c)) return null;
  const puesto = palabraPrincipal(puestoOTitulo);
  const patrones = puesto ? patronesDelCv({ subtitulo: puesto }) : [];

  // Las 60 más nuevas del puesto en la ciudad, y cuántas son (el recuento va
  // antes del LIMIT).
  const delPuesto = patrones.length
    ? await guardado(`parecidas:v2:puesto:${slug(c)}:${patrones.join(",")}`, async () => {
        const rows = await consultaConMargen<OfertaCorta & { n: number }>(
          `WITH casan AS (
             SELECT u.id, u.fecha, count(*) OVER()::int AS n
               FROM ofertas_por_ciudad o, unnest(o.ids, o.titulos, o.fechas) AS u(id, title, fecha)
              WHERE o.ciudad ILIKE $1 AND u.title ~* $2
              ORDER BY u.fecha DESC NULLS LAST LIMIT 60
           )
           SELECT j.id, j.title, j.company, j.city, j.salary, c.n
             FROM casan c JOIN "JobListing" j ON j.id = c.id
            WHERE ${VIVAS}
            ORDER BY c.fecha DESC NULLS LAST`,
          [`%${c}%`, regexDePatrones(patrones)],
          tope
        );
        return {
          de_ese_puesto: rows[0]?.n ?? 0,
          ofertas: rows.map(({ id, title, company, city, salary }) => ({ id, title, company, city, salary })),
        };
      }, principal)
    : { de_ese_puesto: 0, ofertas: [] as OfertaCorta[] };

  const limite = opciones.limite ?? 5;
  const fuera = (l: OfertaCorta[]) => l.filter((o) => o.id !== opciones.excluirId).slice(0, limite);
  const ofertas = fuera(delPuesto.ofertas || []);

  // La ciudad entera solo si no hay nada del puesto (es lo único para lo que
  // se usa), y guardada por ciudad.
  const deLaCiudad = ofertas.length
    ? null
    : await guardado(`parecidas:v2:ciudad:${slug(c)}`, async () => {
        const rows = await consultaConMargen<{ en_ciudad: number; de_la_ciudad: OfertaCorta[] }>(
          `WITH zona AS MATERIALIZED (
             SELECT ids, fechas, total FROM ofertas_por_ciudad WHERE ciudad ILIKE $1
           ), ultimas AS (
             SELECT u.id, u.fecha FROM zona, unnest(zona.ids, zona.fechas) AS u(id, fecha)
              ORDER BY u.fecha DESC NULLS LAST LIMIT 30
           )
           SELECT (SELECT coalesce(sum(total), 0) FROM zona)::int AS en_ciudad,
                  (SELECT coalesce(json_agg(json_build_object('id', j.id, 'title', j.title, 'company', j.company,
                                                              'city', j.city, 'salary', j.salary) ORDER BY u.fecha DESC NULLS LAST), '[]'::json)
                     FROM ultimas u JOIN "JobListing" j ON j.id = u.id
                    WHERE ${VIVAS}) AS de_la_ciudad`,
          [`%${c}%`],
          tope
        );
        return rows[0];
      }, principal);

  return {
    ofertas,
    deLaCiudad: deLaCiudad ? fuera(deLaCiudad.de_la_ciudad || []) : [],
    deEsePuesto: Math.max(0, (delPuesto.de_ese_puesto || 0) - (opciones.excluirId ? 1 : 0)),
    enLaCiudad: deLaCiudad?.en_ciudad || 0,
    puesto,
  };
}
