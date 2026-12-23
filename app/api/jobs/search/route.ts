/**
 * /api/jobs/search - Busqueda paginada en la BD local
 */
import { NextRequest, NextResponse } from "next/server";
import { getPool } from "@/lib/db";
import { buscarOfertasReales } from "@/lib/job-search/real-search";
import { tituloCoincide, expresionesDePalabraEntera, formasDelPuesto } from "@/lib/job-search/sinonimos-puesto";
import { comprobarEnSegundoPlano } from "@/lib/job-search/oferta-viva";
import { salarioMinimoSql } from "@/lib/job-search/salario-sql";
import { paisPorNombre } from "@/lib/paises";
import { correoParaElCv, enviableSql } from "@/lib/job-search/correo-enviable";
import { empresaVisible } from "@/lib/job-search/empresa-visible";
import { formasDeCiudad, condicionCiudad } from "@/lib/job-search/ciudad-busqueda";

/**
 * Ofertas de las APIs externas, solo cuando la base no tiene nada.
 *
 * Auditoría del 3 oct 2026: se devolvía lo que llegara, sin mirar el puesto.
 * "albañil en Buñuel" daba 50 ofertas como "Regional Sales Director" en Múnich,
 * y una palabra inventada también daba 50. Además tardaba hasta 25 s y la
 * pantalla corta a los 15, así que la persona esperaba para nada. Ahora solo
 * pasan las que son del puesto, y si las APIs tardan más de 8 s no se espera.
 */
async function ofertasExternasDelPuesto(keyword: string, location: string) {
  const tope = new Promise<Awaited<ReturnType<typeof buscarOfertasReales>>>((ok) => setTimeout(() => ok([]), 8000));
  const todas = await Promise.race([buscarOfertasReales(keyword, location, 50).catch(() => []), tope]);
  return keyword ? todas.filter((o) => tituloCoincide(o.titulo || "", keyword)) : todas;
}

export const dynamic = "force-dynamic";


/*
 * Los puestos se buscan como palabra entera, con expresiones regulares de
 * Postgres (\m = inicio, \M = fin): con ILIKE '%conductor%' salían 255 ofertas
 * de SEMIconductor. `~*` con límite de palabra SIGUE usando el índice trigram.
 * Las variantes van juntas en como mucho 16 expresiones
 * (expresionesDePalabraEntera, lib/job-search/sinonimos-puesto.ts): con más de
 * 32, Postgres las recompila en cada fila y la búsqueda se hunde.
 */

function rowToOferta(j: Record<string, unknown>, location: string, userSkills: string[] = []) {
  let match = 0;
  const offerKeywords: string[] = Array.isArray(j.keywords) ? j.keywords as string[] : [];
  const title = (j.title as string) || "";
  // Para enseñar, el texto tal cual: la tarjeta sacaba la empresa y la
  // descripción en minúsculas ("hyatt hotel", "grupo ole"), porque se devolvían
  // las versiones pasadas a minúsculas que solo sirven para comparar.
  const descripcionOriginal = ((j.description as string) || "").replace(/^\s*description:\s*/i, "");
  const empresaOriginal = ((j.company as string) || "").trim();
  const fullText = `${title} ${descripcionOriginal} ${empresaOriginal}`.toLowerCase();

  if (userSkills.length > 0 && offerKeywords.length > 0) {
    const matched = offerKeywords.filter(kw =>
      userSkills.some(skill => skill.toLowerCase().includes(kw.toLowerCase()) || kw.toLowerCase().includes(skill.toLowerCase()))
    );
    match = Math.round((matched.length / Math.max(offerKeywords.length, 1)) * 100);
  } else if (userSkills.length > 0) {
    const matched = userSkills.filter(skill => fullText.includes(skill.toLowerCase()));
    match = Math.round((matched.length / Math.max(userSkills.length, 1)) * 100);
  }

  // Si es de otra empresa u otro país (amazon.de en España), o es un genérico que
  // nadie ha confirmado, no se da: la oferta lleva directa a inscribirse en su web
  // (lib/job-search/correo-enviable.ts, 22 dic 2026).
  const correo = correoParaElCv({ correo: j.contactemail as string, empresa: empresaOriginal, pais: j.country as string, confianza: j.contactemailconfianza as string, enviable: j.enviable });

  return {
    id: j.id,
    titulo: title,
    empresa: empresaVisible(empresaOriginal),
    ubicacion: (j.city as string) || (j.province as string) || location,
    salario: (j.salary as string) && (j.salary as string) !== "Ver en oferta" ? (j.salary as string) : "",
    descripcion: descripcionOriginal.slice(0, 200),
    fuente: j.sourcename,
    url: j.sourceurl,
    fecha: j.scrapedat,
    keywords: offerKeywords,
    match: match > 0 ? match : undefined,
    // El email ya estaba guardado en la oferta (78% de las vivas lo tienen),
    // pero no se devolvia, asi que la tarjeta lo pedia a /api/company/extract
    // por el nombre de la empresa y, si eso fallaba, mostraba "sin email aun".
    emailEmpresa: correo,
    emailConfianza: correo ? (j.contactemailconfianza as string) || undefined : undefined,
  };
}

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const keyword  = (searchParams.get("keyword")  || "").trim();
  let location = (searchParams.get("location") || "").trim();
  let country  = (searchParams.get("country")  || "").trim();
  // "¿Dónde?" = un país entero ("Japón", "Australia"): se busca en todo el país.
  // Se buscaba como una ciudad que se llamara así, no salía nada y se acababa
  // en las APIs externas, que son de España: camareros de Sevilla (21 oct 2026).
  const paisEscrito = paisPorNombre(location);
  if (paisEscrito) { country = paisEscrito; location = ""; }
  // Las APIs externas solo buscan en España. Con otro país, mejor "no hay" que
  // ofertas de Zaragoza con la bandera de Japón puesta.
  const externasValen = !country || country.toUpperCase() === "ES";
  const categoria = (searchParams.get("categoria") || "").trim(); // au_pair | live_in_nanny
  // Tope de página: sin él, page=100000 → OFFSET gigante que Postgres materializa
  // y descarta en cada request (DoS de BD barato). 200 páginas × 500 = 100k resultados.
  const page     = Math.min(200, Math.max(1, parseInt(searchParams.get("page") || "1")));
  const jornada      = searchParams.get("jornada") || "";
  const experiencia  = searchParams.get("experiencia") || "";
  // Ofertas para personas con discapacidad ("vagas PCD" en Brasil).
  const inclusiva    = searchParams.get("inclusiva") === "1";
  const salarioMin   = parseInt(searchParams.get("salarioMin") || "0");
  const salarioMax   = parseInt(searchParams.get("salarioMax") || "0");
  // Antes era 500 fijo y se ignoraba lo que pidiera el cliente: cada busqueda
  // devolvia 500 filas aunque la pantalla mostrara 20. Ahora se respeta el
  // parametro, con 100 por defecto y 200 de tope.
  const limit    = Math.min(parseInt(searchParams.get("limit") || "100", 10) || 100, 200);
  const offset   = (page - 1) * limit;

  // Keywords especificas por categoria (mismas que en /api/au-pair/ofertas)
  const NANNY_EXCLUSIONS = `title NOT ILIKE '%administrative%' AND title NOT ILIKE '%assistant%' AND title NOT ILIKE '%apprentice%' AND title NOT ILIKE '%teacher%' AND title NOT ILIKE '%support%' AND title NOT ILIKE '%coordinator%' AND title NOT ILIKE '%substitute%' AND title NOT ILIKE '%manager%' AND title NOT ILIKE '%director%' AND title NOT ILIKE '%supervisor%' AND title NOT ILIKE '%specialist%' AND title NOT ILIKE '%officer%' AND title NOT ILIKE '%receptionist%' AND title NOT ILIKE '%sales%' AND title NOT ILIKE '%marketing%' AND title NOT ILIKE '%payroll%' AND title NOT ILIKE '%accountant%' AND title NOT ILIKE '%clerk%' AND title NOT ILIKE '%secretary%' AND title NOT ILIKE '%office%' AND title NOT ILIKE '%reception%'`;
  const CATEGORIA_KEYWORDS: Record<string, string> = {
    au_pair: `(title ILIKE '%au pair%' OR title ILIKE '%aupair%' OR title ILIKE '%niñera%' OR title ILIKE '%canguro%' OR (title ILIKE '%nanny%' AND ${NANNY_EXCLUSIONS}))`,
    live_in_nanny: `(title ILIKE '%live in nanny%' OR title ILIKE '%live-in nanny%' OR title ILIKE '%live-in caregiver%' OR title ILIKE '%live in caregiver%' OR title ILIKE '%niñera interna%' OR title ILIKE '%nanny interna%' OR title ILIKE '%full-time nanny%' OR title ILIKE '%professional nanny%' OR title ILIKE '%nanny housekeeper%' OR title ILIKE '%nanny/housekeeper%' OR title ILIKE '%live out nanny%' OR title ILIKE '%nanny live%' OR title ILIKE '%cuidador interno%' OR title ILIKE '%cuidadora interna%' OR (title ILIKE '%nanny%' AND ${NANNY_EXCLUSIONS}))`,
  };

  if (!keyword && !location && !country && !categoria) {
    return NextResponse.json({ error: "Debes introducir al menos una palabra clave, ubicacion o pais" }, { status: 400 });
  }

  let userSkills: string[] = [];
  try {
    const skillsHeader = request.headers.get("x-user-skills");
    if (skillsHeader) {
      userSkills = skillsHeader.split(",").map(s => s.trim()).filter(Boolean);
    }
  } catch { /* ignorar */ }

  try {
    const pool = getPool();
    const params: (string | boolean | number)[] = [true];
    // Solo ofertas vivas: isActive Y no caducadas. Sin este guard de expiresAt la
    // búsqueda servía ~1,9M ofertas caducadas (expiresAt en el pasado) como si
    // fueran válidas → la app parecía desfasada. NULL = sin fecha conocida, se deja pasar.
    const conditions: string[] = ['"isActive" = $1', '("expiresAt" > NOW() OR "expiresAt" IS NULL)'];
    let idx = 2;

    // Keyword: si hay categoria, la categoria YA filtra — el keyword es redundante
    // (evita que "au pair" no matchee ofertas con "nanny" en el titulo)
    // Se guardan DOS versiones del filtro de palabra clave, ligera y completa.
    //
    // Buscar en `description` obliga a Postgres a recorrer los 3,5 millones de
    // filas: hay indice trigram sobre title, city y province, pero NO sobre
    // description (haria falta uno de 1-2 GB, solo el texto ya ocupa 1.100 MB).
    // Medido en produccion con "camarero":
    //    title + description -> Parallel Seq Scan, 11.566 ms
    //    solo title          -> Bitmap Index Scan, milisegundos
    //
    // Asi que primero se busca por titulo y empresa, que va por indice, y solo
    // si no salen resultados suficientes se repite ampliando a la descripcion.
    // La inmensa mayoria de las busquedas se resuelven en la primera pasada.
    let condicionKeywordLigera = "";
    let condicionKeywordCompleta = "";
    if (keyword && !categoria) {
      const STOP_WORDS = new Set(["de", "la", "el", "en", "del", "las", "los", "un", "una", "y", "o", "a", "para", "por", "con", "sin", "que", "es", "se", "no", "al", "lo", "le", "the", "of", "in", "and", "to", "for", "a"]);
      const words = keyword.split(/\s+/).filter(w => w.length > 2 && !STOP_WORDS.has(w.toLowerCase()));
      if (words.length > 1) {
        const ligeras: string[] = [];
        const completas: string[] = [];
        for (const w of words) {
          // En los dos géneros (23 dic 2026): "encargada de tienda" daba 5 ofertas en
          // toda España y, contando "encargado", son 60.
          const formas = formasDelPuesto(w).map((f) => {
            params.push(`%${f}%`);
            return idx++;
          });
          ligeras.push(`(${formas.map((i) => `title ILIKE $${i} OR company ILIKE $${i}`).join(" OR ")})`);
          completas.push(`(${formas.map((i) => `title ILIKE $${i} OR description ILIKE $${i} OR company ILIKE $${i}`).join(" OR ")})`);
        }
        condicionKeywordLigera = `(${ligeras.join(" AND ")})`;
        condicionKeywordCompleta = `(${completas.join(" AND ")})`;
      } else {
        // Se busca el termino Y sus equivalentes en otros idiomas. Sin esto,
        // "camarero en Paris" no encontraba nada (alli las ofertas dicen
        // "serveur") y acababa cayendo en el respaldo por ciudad, que devolvia
        // ingenieros y desarrolladores como si fueran camareros.
        const { expandirPuesto } = await import("@/lib/job-search/sinonimos-puesto");
        const variantes = expandirPuesto(keyword);
        // Si la palabra es un puesto conocido (tiene equivalentes), no se busca
        // en `company`: nadie busca una empresa llamada "nurse", y `company` no
        // tiene índice trigram, así que el OR obligaba a leer el país entero.
        // "enfermera" en Alemania (18 variantes): 19 s y el corte de 15 s del
        // pool → caía a las APIs externas. Solo por título: 2,4 s, el mismo
        // total (12.496). Medido en producción el 10 oct 2026.
        const esPuestoConocido = variantes.length > 1;
        const orsLigeros: string[] = [];
        const orsCompletos: string[] = [];
        for (const expresion of expresionesDePalabraEntera(variantes)) {
          params.push(expresion);
          const i = idx++;
          orsLigeros.push(esPuestoConocido ? `title ~* $${i}` : `title ~* $${i} OR company ~* $${i}`);
          orsCompletos.push(`title ~* $${i} OR description ~* $${i} OR company ~* $${i}`);
        }
        condicionKeywordLigera = `(${orsLigeros.join(" OR ")})`;
        condicionKeywordCompleta = `(${orsCompletos.join(" OR ")})`;
      }
      // Se añade la ligera; más abajo se sustituye por la completa si hace falta.
      conditions.push(condicionKeywordLigera);
    }

   // Filtro por pais (case-insensitive: DB tiene 'uk' y 'UK' mezclados).
   // lower() = lower() y no ILIKE: así entra por el índice
   // idx_joblisting_country_lower_vivas. ILIKE no puede usar un btree.
   let condicionPais = "";
   if (country) {
      condicionPais = `lower("country") = lower($${idx})`;
      conditions.push(condicionPais);
     params.push(country);
     idx++;
   }

    // Ciudad: extraer solo el nombre de ciudad, ignorando provincia/comunidad
    let cityParts = "";
    if (location) {
      const partes = location.split(/[,\-]/).map(p => p.trim());
      const provincias = [
        "navarra", "la rioja", "madrid", "cataluña", "valencia", "andalucía", "andalucia",
        "aragon", "aragón", "pais vasco", "país vasco", "murcia", "extremadura", "galicia",
        "asturias", "cantabria", "castilla y leon", "castilla y león", "castilla la mancha",
        "castilla-la mancha", "baleares", "canarias", "comunidad", "provincia", "region", "región"
      ];
      for (const parte of partes) {
        const parteLower = parte.toLowerCase();
        if (!provincias.some(p => parteLower.includes(p) || p.includes(parteLower))) {
          cityParts = parte;
          break;
        }
      }
      if (!cityParts && partes.length > 0) {
        cityParts = partes[0];
      }
    }
    // "São Paulo" y "Sao Paulo", "Košice" y "Kosice": la ciudad se busca en
    // varias formas a la vez, con la misma expresión del índice
    // (lib/job-search/ciudad-busqueda.ts). Para una ciudad española, una sola.
    const formasCiudad = cityParts ? formasDeCiudad(cityParts) : [];
    if (formasCiudad.length) {
      conditions.push(condicionCiudad(idx, formasCiudad.length));
      for (const f of formasCiudad) params.push(`%${f}%`);
      idx += formasCiudad.length;
    }

    // LOS FILTROS, EN LOS IDIOMAS DE LAS OFERTAS (lib/job-search/filtros.ts).
    //
    // Solo sabían español: "parcial" en Reino Unido daba 0 y "remoto" en
    // Alemania se cortaba por tiempo leyendo 545.000 descripciones.
    //
    // La descripción solo se lee si algo ya ha recortado las filas (palabra o
    // ciudad). Con el país solo, se mira el título, que va por índice: leer la
    // descripción de todo un país grande no termina a tiempo.
    const { regexFiltro } = await import("@/lib/job-search/filtros");
    const acotada = !!keyword || !!cityParts;
    const condicionFiltro = (rx: string): string => {
      params.push(rx);
      const i = idx++;
      return acotada ? `(title ~* $${i} OR description ~* $${i})` : `title ~* $${i}`;
    };
    if (jornada === "remoto") {
      conditions.push(condicionFiltro(regexFiltro("remoto")));
    } else if (jornada === "parcial") {
      conditions.push(condicionFiltro(regexFiltro("parcial")));
    } else if (jornada === "completa") {
      // Antes no tenía condición y daba lo mismo que "Todas". Casi ninguna
      // oferta a tiempo completo lo dice: se quitan las que dicen ser parciales.
      params.push(regexFiltro("parcial"));
      conditions.push(`title !~* $${idx++}`);
    }
    if (inclusiva) {
      conditions.push(condicionFiltro(regexFiltro("inclusiva")));
    }
    if (experiencia === "sin-experiencia") {
      conditions.push(condicionFiltro(regexFiltro("sinExperiencia")));
    }

    // Filtro por experiencia (los tramos de años; "sin experiencia" va arriba)
    if (experiencia && experiencia !== "sin-experiencia") {
      const expMap: Record<string, string[]> = {
        "1-3": ["%1 año%", "%2 años%", "%3 años%", "%junior%"],
        "3-5": ["%3 años%", "%5 años%", "%mid%", "%mid-level%"],
        "5-10": ["%5 años%", "%10 años%", "%senior%"],
        "10+": ["%10 años%", "%senior%", "%lead%", "%head of%", "%director%"],
      };
      const keywords = expMap[experiencia] || [];
      if (keywords.length > 0) {
        const orClauses = keywords.map((_, i) => {
          const pi = idx + i;
          return `(title ILIKE $${pi} OR description ILIKE $${pi})`;
        });
        conditions.push(`(${orClauses.join(" OR ")})`);
        keywords.forEach(k => params.push(k));
        idx += keywords.length;
      }
    }

    // EL FILTRO DE SALARIO.
    //
    // Antes borraba TODO lo que no fuera un digito y pegaba lo que quedaba:
    //
    //     "30000 - 30000"  →  3000030000     pasa cualquier filtro
    //     "12 - 12"        →  1212           no pasa ninguno
    //     "£100,000"       →  100000         este por casualidad salia bien
    //
    // El salario se guarda casi siempre como rango ("30000 - 30000" son 488.699
    // ofertas vivas), asi que tres de cada cuatro numeros salian inflados. El
    // filtro no filtraba: devolvia de todo y el usuario se lo creia.
    //
    // Lo correcto es quedarse con el PRIMER numero, que es el minimo del rango.
    // Pero antes hay que quitar los separadores de miles, o "£100,000 - 100,000"
    // se convierte en 100. Se pasa dos veces para cubrir millones (1.234.567).
    //
    // Lo que sigue sin resolver: los 94.217 salarios por hora ("13.9 per hour")
    // dan 13 y no casan con un filtro anual. Convertirlos exigiria inventarse
    // las horas semanales de cada oferta, asi que quedan fuera del filtro, igual
    // que antes. Esta anotado en AUDITORIA-PENDIENTE.md.
    // La fórmula vive en lib/job-search/salario-sql.ts: el centinela prueba la misma.
    const SALARIO_MINIMO_SQL = salarioMinimoSql();

    if (salarioMin > 0) {
      conditions.push(`(salary ~ '[0-9]' AND ${SALARIO_MINIMO_SQL} >= $${idx})`);
      params.push(salarioMin);
      idx++;
    }

    if (salarioMax > 0) {
      conditions.push(`(salary ~ '[0-9]' AND ${SALARIO_MINIMO_SQL} <= $${idx})`);
      params.push(salarioMax);
      idx++;
    }

    // Filtro por categoria (au_pair / live_in_nanny) — SEPARADOS: son sectores distintos
    if (categoria === "au_pair") {
      // Solo au pair estricto — sin nanny genéricas
      conditions.push(`(title ILIKE '%au pair%' OR title ILIKE '%aupair%' OR title ILIKE '%niñera%' OR title ILIKE '%canguro%')`);
    } else if (categoria === "live_in_nanny") {
      // Live-in nanny + términos específicos de nanny profesional/interna
      conditions.push(`(${CATEGORIA_KEYWORDS["live_in_nanny"]})`);
    } else if (categoria && CATEGORIA_KEYWORDS[categoria]) {
      conditions.push(CATEGORIA_KEYWORDS[categoria]);
    }

    const whereClause = conditions.join(" AND ");
    params.push(limit, offset);

    // LA CONSULTA, EN TRES PASOS (7 nov 2026). Mismas ofertas, mismo orden y
    // mismo total que el SELECT con COUNT(*) OVER() de antes, pero:
    //
    // 1. Primero solo el id y la fecha de las que cumplen (cand). Antes se
    //    sacaba la descripción de TODAS para contar y barajar, y solo se
    //    enseñan las de la página.
    // 2. Con ciudad Y país, el país se mira fuera de cand. Dentro, Postgres
    //    cruzaba el índice del país con el de la ciudad y leía del disco todas
    //    las ofertas de Madrid (24.253 páginas, 6,8 s) para mirarles el
    //    título: cree que el país deja 1 de cada 200 (su índice es parcial y
    //    no tiene estadísticas) y no sabe que Madrid está entera en España.
    //    Sin el país dentro, cruza la ciudad con los títulos y lee 330 páginas:
    //    "camarero" en Madrid, de 10,5-16 s a 2,3 s, con las mismas 210. En una
    //    ciudad pequeña (Tudela) va directo por la ciudad: 26 ms.
    // 3. Se ordena, se corta la página y solo de esas se lee el texto.
    //
    // PRIMERO LAS QUE SE PUEDEN SOLICITAR AQUÍ (22 dic 2026, Michel): las que tienen
    // un correo al que sí se puede mandar el CV (correo_estado); después, las que se
    // solicitan en su web. Dentro de cada grupo, el orden de siempre, pero por turnos:
    // una oferta de cada empresa, luego otra… Sin turnos, una sola se llevaba un tercio
    // de los primeros puestos y solo se le puede escribir una vez cada 15 días.
    const paisFuera = !!condicionPais && formasCiudad.length > 0;
    const orden = (a: string, turno = `${a}turno NULLS LAST, `) => `
        ${turno}CASE WHEN ${a}"scrapedAt" > NOW() - INTERVAL '7 days' THEN 0
             WHEN ${a}"scrapedAt" > NOW() - INTERVAL '30 days' THEN 1
             ELSE 2 END,
        md5(${a}id::text || to_char(NOW(), 'YYYYDDD'))`;
    const construirSql = (conds: string[]) => `
      WITH cand AS MATERIALIZED (
        SELECT id, "scrapedAt", country, company, "contactEmail", "contactEmailConfianza" FROM "JobListing"
         WHERE ${(paisFuera ? conds.filter(c => c !== condicionPais) : conds).join(" AND ")}
      ), vale AS MATERIALIZED (
        SELECT id, "scrapedAt",
               COALESCE(ce.enviable AND (ce.motivo <> 'solo_su_oferta' OR "contactEmailConfianza" = 'alta'), "contactEmail" <> '' AND "contactEmailConfianza" = 'alta', false) AS enviable, "contactEmail" AS correo
          FROM cand LEFT JOIN correo_estado ce
            ON ce.empresa = COALESCE(lower(company), '') AND ce.pais = lower(country) AND ce.email = lower("contactEmail")
        ${paisFuera ? ` WHERE ${condicionPais}` : ""}
      ), turnos AS (
        SELECT id, row_number() OVER (PARTITION BY lower(correo) ORDER BY ${orden("", "")}) AS turno FROM vale WHERE enviable
      ), pagina AS (
        SELECT v.id, v."scrapedAt", v.enviable, t.turno FROM vale v LEFT JOIN turnos t ON t.id = v.id
         ORDER BY ${orden("v.", "t.turno NULLS LAST, ")} LIMIT $${idx} OFFSET $${idx + 1}
      )
      SELECT j.id, j.title, j.company, j.city, j.province, j.salary,
             -- Solo el principio: mapJob() ya recorta a 200 caracteres.
             LEFT(j.description, 300) AS description,
             j."sourceUrl" AS sourceurl, j."sourceName" AS sourcename, j."scrapedAt" AS scrapedat,
             j."contactEmail" AS contactemail, j."contactEmailConfianza" AS contactemailconfianza, j.country,
             p.enviable, (SELECT count(*) FROM vale WHERE enviable) AS total_directas,
             (SELECT count(*) FROM vale) AS total_encontrado
        FROM pagina p JOIN "JobListing" j ON j.id = p.id
       ORDER BY ${orden("p.")}
    `;

    // TODO UN PAÍS, SIN PALABRA NI CIUDAD (21 oct 2026): "Ver todas las ofertas
    // en Estados Unidos" desde Emigrar. Ordenar al azar y contar todas las del
    // país tardaba 16 s en EE. UU. (se cortaba a los 15 y salían ofertas de
    // España), 7 s en Reino Unido y 5 en Australia. En los países grandes se
    // sacan las más nuevas por el índice de createdAt (28 ms en EE. UU.) y se
    // cuenta hasta 10.000. En los pequeños se sigue como siempre: en Japón
    // (3.700) ordenarlas todas tarda 0,6 s y el índice de fechas, 2,6.
    // "Jornada completa" cabe aquí: es quitar las parciales, y se filtra igual
    // mientras se recorren las más nuevas por el índice de fechas.
    const soloPais = !!country && !keyword && !cityParts && !categoria && (!jornada || jornada === "completa") && !experiencia && !inclusiva && !salarioMin && !salarioMax;
    if (soloPais) {
      const TOPE = 10000;
      const paramsWhere = params.slice(0, -2);
      const cuenta = await pool.query(`SELECT count(*)::int AS n FROM (SELECT 1 FROM "JobListing" WHERE ${whereClause} LIMIT ${TOPE + 1}) t`, paramsWhere);
      if (cuenta.rows[0].n > TOPE) {
        const nuevas = await pool.query(
          `SELECT id, title, company, city, province, salary, LEFT(description, 300) AS description,
                  "sourceUrl" AS sourceurl, "sourceName" AS sourcename, "scrapedAt" AS scrapedat,
                  "contactEmail" AS contactemail, "contactEmailConfianza" AS contactemailconfianza, country,
                  ${enviableSql()} AS enviable
             FROM "JobListing" WHERE ${whereClause}
            ORDER BY "createdAt" DESC
            LIMIT $${idx} OFFSET $${idx + 1}`,
          params
        );
        const ofertasPais = deduplicar(nuevas.rows).map(j => rowToOferta(j, location, userSkills));
        comprobarEnSegundoPlano(ofertasPais.map(o => String(o.id)));
        return NextResponse.json({ ofertas: ofertasPais, total: TOPE, masDe: true, page, hasMore: offset + nuevas.rows.length < TOPE, keyword, location, source: "database-pais" });
      }
    }

    // TODO UN PAÍS CON UN FILTRO, SIN PALABRA NI CIUDAD (5 nov 2026): "En todo
    // Reino Unido" + "Jornada parcial". Se cortaba a los 15 s en Reino Unido,
    // Alemania, EE. UU. y Francia, y no por falta de índice: el plan ya cruza
    // el índice del país con el de títulos. Lo lento era lo de después: para
    // contar y barajar, la consulta normal leía del disco TODAS las que cumplen
    // (decenas de miles con "part time" o "Homeoffice"), cada una con su
    // descripción. Medido en la web: Reino Unido + discapacidad (1 oferta),
    // 2,3 s; España + remoto (6.545), 7,9 s; las de decenas de miles, corte.
    //
    // Aquí se para en las primeras 1.001 que cumplen: si hay menos, son todas y
    // el total es exacto (Brasil + discapacidad, 862); si hay más, el total es
    // "más de 1.000". Se barajan igual que siempre y solo se lee el texto de
    // las de la página. Es la misma idea que "todo el país" sin filtro, arriba.
    //
    // Con eso, medido en la web con el servidor tranquilo: EE. UU. parcial
    // 4,8 s, Reino Unido parcial 6,2 s, Alemania remoto 13,9 s. Francia parcial
    // seguía cortándose: tiene pocas y hay que recorrerlas todas, y con los
    // 4 MB de work_mem de la base la lista de candidatas se vuelve "por
    // páginas" y hay que releer cada página entera. Con 64 MB, solo en esta
    // consulta, la lista es exacta; para una tabla de 4,5 GB no pasa de ~40 MB.
    const paisConFiltro = !!country && !keyword && !cityParts && !categoria && !salarioMin && !salarioMax
      && (jornada === "parcial" || jornada === "remoto" || inclusiva || experiencia === "sin-experiencia")
      && (!experiencia || experiencia === "sin-experiencia");
    if (paisConFiltro) {
      const TOPE = 1000;
      const cliente = await pool.connect();
      try {
        await cliente.query("BEGIN READ ONLY");
        await cliente.query("SET LOCAL work_mem = '64MB'");
        const r = await cliente.query(
          `WITH cand AS MATERIALIZED (
             SELECT id, "scrapedAt" FROM "JobListing" WHERE ${whereClause} LIMIT ${TOPE + 1}
           )
           SELECT j.id, j.title, j.company, j.city, j.province, j.salary, LEFT(j.description, 300) AS description,
                  j."sourceUrl" AS sourceurl, j."sourceName" AS sourcename, j."scrapedAt" AS scrapedat,
                  j."contactEmail" AS contactemail, j."contactEmailConfianza" AS contactemailconfianza, j.country,
                  ${enviableSql("j.")} AS enviable,
                  (SELECT count(*) FROM cand) AS total_encontrado
             FROM cand c JOIN "JobListing" j ON j.id = c.id
            ORDER BY enviable DESC,
              CASE WHEN c."scrapedAt" > NOW() - INTERVAL '7 days' THEN 0
                   WHEN c."scrapedAt" > NOW() - INTERVAL '30 days' THEN 1
                   ELSE 2 END,
              md5(c.id::text || to_char(NOW(), 'YYYYDDD'))
            LIMIT $${idx} OFFSET $${idx + 1}`,
          params
        );
        await cliente.query("COMMIT");
        const encontradas = parseInt(String(r.rows[0]?.total_encontrado || "0"), 10);
        const masDe = encontradas > TOPE;
        const total = masDe ? TOPE : encontradas;
        const ofertasPais = deduplicar(r.rows).map(j => rowToOferta(j, location, userSkills));
        comprobarEnSegundoPlano(ofertasPais.map(o => String(o.id)));
        return NextResponse.json({ ofertas: ofertasPais, total, masDe, page, hasMore: offset + r.rows.length < total, keyword, location, source: masDe ? "database-pais-filtro-tope" : "database-pais-filtro" });
      } catch (e) {
        await cliente.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        cliente.release();
      }
    }

    // En una transacción de solo lectura con work_mem a 64 MB, como "todo un
    // país con un filtro": con los 4 MB de la base, la lista de las 577.000
    // ofertas de Alemania se volvía "por páginas" y había que releer 14.613
    // páginas enteras. "camarero" en Alemania: 16,9 s → 4,8 s (7 nov 2026).
    let dbResult: { rows: Record<string, unknown>[] };
    let descripcionCortada = false;
    const cliente = await pool.connect();
    try {
      await cliente.query("BEGIN READ ONLY");
      await cliente.query("SET LOCAL work_mem = '64MB'");
      dbResult = await cliente.query(construirSql(conditions), params);

      // Segunda pasada: si buscando por título y empresa no sale bastante, se
      // amplía a la descripción. Es la consulta cara (la descripción no tiene
      // índice: se lee la de todas las ofertas del país o de la ciudad), así
      // que solo se paga cuando de verdad hace falta.
      //
      // Y con tope propio de 5 s (7 nov 2026). Medido en producción con el
      // servidor tranquilo: en una ciudad pequeña tarda 0,2 s (soldador en
      // Tudela) y en un país pequeño 5 s (jardinero en Colombia), pero en
      // Madrid 12 s (fontanero) y en todo México o toda España más de 25 s
      // (mesero, albañil). Antes podía gastar los 15 s enteros y, si no
      // acababa, se perdían también las del título: la pantalla decía "no hay
      // ofertas" con "mesero" en todo México. Si no acaba a tiempo, se enseñan
      // las que ya salieron por el título. Si no había ninguna, sigue siendo
      // un error ("ha tardado"), no un "no hay".
      if (condicionKeywordCompleta && dbResult.rows.length < Math.min(limit, 10)) {
        const ampliadas = conditions.map(c => (c === condicionKeywordLigera ? condicionKeywordCompleta : c));
        console.log(`[search] "${keyword}": ${dbResult.rows.length} por titulo, amplio a descripcion`);
        await cliente.query("SET LOCAL statement_timeout = '5s'");
        try {
          dbResult = await cliente.query(construirSql(ampliadas), params);
        } catch (e) {
          // 57014 = cancelada por tiempo. Cualquier otro error, para arriba.
          if (dbResult.rows.length === 0 || (e as { code?: string }).code !== "57014") throw e;
          descripcionCortada = true;
          console.log(`[search] "${keyword}": la descripcion no acabo en 5 s, se dan las ${dbResult.rows.length} del titulo`);
        }
      }
      // Si la segunda pasada se canceló, la transacción ya está abortada y
      // COMMIT la cierra sin error.
      await cliente.query("COMMIT");
    } catch (e) {
      await cliente.query("ROLLBACK").catch(() => {});
      throw e;
    } finally {
      cliente.release();
    }

    const totalDB = parseInt(String(dbResult.rows[0]?.total_encontrado || "0"), 10);

    // Se agrupa por PUESTO+EMPRESA+CIUDAD, no por enlace. La misma oferta llega
    // por varias fuentes y cada una le pone su URL, asi que agrupar por enlace no
    // quitaba ni una: el 22 sep 2026 habia 23.237 grupos repetidos en la base, y
    // una ETT alemana salia 72 veces seguidas con el mismo puesto en el mismo
    // pueblo. Se queda la primera, que por el orden de la consulta es la mas
    // reciente.
    function deduplicar(rows: Record<string, unknown>[]) {
      const seen = new Set<string>();
      const limpiar = (v: unknown) =>
        String(v || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\s+/g, " ").trim();
      return rows.filter(j => {
        const key = `${limpiar(j.title)}|${limpiar(j.company)}|${limpiar(j.city)}`;
        // Sin puesto y sin empresa no hay forma de comparar: se deja pasar.
        if (key === "||") return true;
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    }

    // Fallback ciudad: NO aplicar si hay categoria
    // El umbral se compara con lo que se pidio, no con un 10 fijo: con limit=5
    // una busqueda que devolvia sus 5 resultados correctos se consideraba
    // "insuficiente" y saltaba al respaldo igualmente.
    // Con filtro de jornada o experiencia tampoco: el respaldo no los aplica, y
    // "jornada parcial" devolvía las mismas ofertas que sin filtro.
    // Si la descripción no acabó a tiempo, tampoco: este respaldo vuelve a leer
    // las descripciones de la misma ciudad (fontanero en Madrid: otros 11,7 s).
    if (keyword && cityParts && !descripcionCortada && dbResult.rows.length < Math.min(10, limit) && !categoria && !jornada && !experiencia && !inclusiva) {
      // El recuento tiene que filtrar por lo mismo que la consulta de abajo. Si
      // cuenta sin el pais, cuenta los Toledo de Ohio y decide que hay material
      // de sobra para lanzar el respaldo cuando en realidad no lo hay.
      const paramsCuenta: string[] = formasCiudad.map(f => `%${f}%`);
      let condPaisCuenta = "";
      if (country) {
        paramsCuenta.push(country);
        condPaisCuenta = ` AND lower("country") = lower($${paramsCuenta.length})`;
      }
      // Solo hace falta saber si hay más de las que ya salieron + 5: se cuenta
      // hasta ahí. Contar las 32.000 de Madrid enteras costaba 6 s de disco.
      const bastan = dbResult.rows.length + 6;
      const locCount = await pool.query(
        `SELECT COUNT(*) FROM (SELECT 1 FROM "JobListing" WHERE "isActive" = true AND ("expiresAt" > NOW() OR "expiresAt" IS NULL) AND ${condicionCiudad(1, formasCiudad.length)}${condPaisCuenta} LIMIT ${bastan}) t`,
        paramsCuenta
      );
      const locTotal = parseInt(locCount.rows[0].count);
      if (locTotal > dbResult.rows.length + 5) {
        const locOffset = (page - 1) * limit;
        // El respaldo amplia la ZONA, nunca el PUESTO.
        //
        // Antes la palabra buscada solo se usaba para ORDENAR: la consulta
        // filtraba unicamente por ciudad y devolvia lo que hubiera, poniendo
        // las coincidencias delante. Resultado real: "camarero en Paris"
        // devolvia 8 ofertas y NINGUNA era de camarero (salian ingenieros,
        // DevOps, recursos humanos). Es peor que no devolver nada, porque el
        // usuario deja de fiarse del buscador.
        const { expandirPuesto: expandir } = await import("@/lib/job-search/sinonimos-puesto");
        const variantesLoc = expandir(keyword);
        const locParams: (string | number)[] = formasCiudad.map(f => `%${f}%`);

        // EL RESPALDO AMPLIA LA ZONA, PERO NO SE SALTA EL PAIS.
        //
        // Esta consulta filtraba solo por ciudad. Y hay ciudades que se llaman
        // igual en sitios distintos: Toledo esta en Castilla-La Mancha y en
        // Ohio, Valencia en España y en Venezuela, Cordoba en Andalucia y en
        // Argentina. Quien buscaba "camarero en Toledo" con Espana elegida
        // podia recibir ofertas de Estados Unidos, y el filtro de pais seguia
        // marcado en pantalla como si se estuviera aplicando.
        let condPais = "";
        if (country) {
          locParams.push(country);
          condPais = ` AND lower("country") = lower($${locParams.length})`;
        }

        const orsLoc: string[] = [];
        for (const expresion of expresionesDePalabraEntera(variantesLoc)) {
          locParams.push(expresion);
          const i = locParams.length;
          orsLoc.push(`title ~* $${i} OR description ~* $${i}`);
        }
        locParams.push(limit, locOffset);
        const iLimit = locParams.length - 1;
        const iOffset = locParams.length;

        const locResult = await pool.query(
          `SELECT id, title, company, city, province, salary, LEFT(description, 300) AS description,
                  "sourceUrl" AS sourceurl, "sourceName" AS sourcename, "scrapedAt" AS scrapedat,
                  "contactEmail" AS contactemail, "contactEmailConfianza" AS contactemailconfianza, country,
                  ${enviableSql()} AS enviable,
                  COUNT(*) OVER() AS total_encontrado
             FROM "JobListing"
            WHERE "isActive" = true AND ("expiresAt" > NOW() OR "expiresAt" IS NULL)
              AND ${condicionCiudad(1, formasCiudad.length)}
              AND (${orsLoc.join(" OR ")})${condPais}
            ORDER BY enviable DESC,
              CASE WHEN "scrapedAt" > NOW() - INTERVAL '7 days' THEN 0
                   WHEN "scrapedAt" > NOW() - INTERVAL '30 days' THEN 1
                   ELSE 2 END,
              md5(id::text || to_char(NOW(), 'YYYYDDD'))
            LIMIT $${iLimit} OFFSET $${iOffset}`,
          locParams
        );
        const locOfertas = deduplicar(locResult.rows).map(j => rowToOferta(j, location, userSkills));
        comprobarEnSegundoPlano(locOfertas.map(o => String(o.id)));
        // El total tiene que ser el de la consulta FILTRADA, no el de la ciudad.
        // Antes se devolvia locTotal (todas las ofertas de la ciudad): la app
        // anunciaba "20.543 ofertas de camarero en Paris" cuando no habia
        // ninguna, y la paginacion prometia paginas que no existian.
        const totalReal = parseInt(String(locResult.rows[0]?.total_encontrado || locOfertas.length), 10);
        // Solo si trae más (23 dic 2026). Este respaldo busca la frase entera, y con
        // "encargada de tienda" no casa "Encargado/a de tienda": en Sevilla daba 0 y
        // tapaba la que ya había salido arriba.
        if (!dbResult.rows.length || locResult.rows.length > dbResult.rows.length) {
          return NextResponse.json({
            ofertas: locOfertas,
            total: totalReal,
            page,
            hasMore: locOffset + locOfertas.length < totalReal,
            keyword,
            location,
            source: "database-city-fallback",
          });
        }
      }
    }

    if (dbResult.rows.length >= 1 || page > 1) {
      const deduped = deduplicar(dbResult.rows);
      // La jornada ya la filtra la consulta (título o descripción). Aquí se
      // volvía a filtrar solo por título y DESPUÉS de paginar: quitaba ofertas
      // buenas y el total dejaba de cuadrar con lo que se veía.
      const ofertas = deduped.map(j => rowToOferta(j, location, userSkills));
      // Las que ya no estén en la web de origen se retiran para la próxima búsqueda.
      comprobarEnSegundoPlano(ofertas.map(o => String(o.id)));
      return NextResponse.json({ ofertas, total: totalDB, totalDirectas: Number(dbResult.rows[0]?.total_directas || 0), page, hasMore: offset + ofertas.length < totalDB, keyword, location, source: "database" });
    }

    // NUNCA fallback a live-api para busquedas categorizadas
    if (categoria) {
      return NextResponse.json({ ofertas: [], total: 0, page, hasMore: false, keyword, location, source: "database-category-noresults" });
    }
    // Con filtros que las APIs externas no entienden, mejor "no hay" que ofertas que no los cumplen.
    if (jornada || experiencia || inclusiva) {
      return NextResponse.json({ ofertas: [], total: 0, page, hasMore: false, keyword, location, source: "database-filtro-noresults" });
    }
    if (!externasValen) {
      return NextResponse.json({ ofertas: [], total: 0, page, hasMore: false, keyword, location, source: "database-pais-noresults" });
    }
    console.log("[Search] BD: 0 -> APIs en tiempo real");
    const apiOfertas = await ofertasExternasDelPuesto(keyword, location);
    return NextResponse.json({ ofertas: apiOfertas, total: apiOfertas.length, page: 1, hasMore: false, keyword, location, source: "live-api" });

  } catch (error) {
    console.error("Error en busqueda:", (error as Error).message);
    if (categoria) {
      return NextResponse.json({ ofertas: [], total: 0, page: 1, hasMore: false, source: "database-category-error" });
    }
    if (!externasValen) {
      return NextResponse.json({ error: "La búsqueda ha tardado demasiado. Prueba con una palabra o una ciudad." }, { status: 503 });
    }
    try {
      const apiOfertas = await ofertasExternasDelPuesto(keyword, location);
      return NextResponse.json({ ofertas: apiOfertas, total: apiOfertas.length, page: 1, hasMore: false, keyword, location, source: "live-api-fallback" });
    } catch {
      return NextResponse.json({ error: "Error al buscar ofertas" }, { status: 500 });
    }
  }
}
