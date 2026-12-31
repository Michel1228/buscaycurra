#!/usr/bin/env node
import { readFileSync, readdirSync } from 'fs';
/**
 * 🔒 SELLO DE VERIFICACIÓN — BuscayCurra
 * 
 * Tests que garantizan que los fixes críticos NO se rompen.
 * Ejecutar tras cada deploy: node scripts/sello-verificacion.mjs
 */

const BASE = process.env.BASE_URL || 'https://buscaycurra.es';
// Sin valor por defecto A PROPOSITO. Antes habia uno escrito aqui, y este
// fichero esta en un repositorio publico; ademas se rotó en la auditoria, asi
// que el check fallaba haciendo creer que el endpoint estaba roto cuando lo
// unico caducado era el secreto. Si no se define, la comprobacion se salta y
// lo dice, en vez de dar un fallo que no es.
const ALERTS_SECRET = process.env.ALERTS_SECRET || '';

let passed = 0;
let failed = 0;

/**
 * Ejecuta una comprobación. Devuelve una promesa siempre, para poder esperar
 * a todas antes de dar el resultado.
 *
 * OJO: antes esto no hacía `await` de las funciones async, y una promesa
 * siempre cuenta como verdadera. Resultado: todos los checks que hacían
 * peticiones HTTP pasaban aunque el sitio estuviera caído. Eran decorativos.
 */
const pendientes = [];
function test(name, fn) {
  const p = (async () => {
    try {
      const result = await fn();
      if (result) {
        console.log(`  ✅ ${name}`);
        passed++;
      } else {
        console.log(`  ❌ ${name} — FAIL`);
        failed++;
      }
    } catch (e) {
      console.log(`  💥 ${name} — ERROR: ${e.message}`);
      failed++;
    }
  })();
  pendientes.push(p);
  return p;
}

console.log('\n🔒 SELLO DE VERIFICACIÓN BuscayCurra\n');

// ═══════════════════════════════════════════════════════════════
// BLOQUE 1: detectIntent — regex de intenciones
// ═══════════════════════════════════════════════════════════════
console.log('📋 BLOQUE 1: detectIntent regex');

const entrevistaPrepRe = /(prep[aá]r|practicar|simul).*(entrevista)|entrevista.*(prep[aá]r|practica)/i;
test('entrevista_prep: "prepárame para entrevista desarrollador"', () => entrevistaPrepRe.test('prepárame para entrevista desarrollador backend'));
test('entrevista_prep: "preparar entrevista"', () => entrevistaPrepRe.test('preparar entrevista de trabajo'));
test('entrevista_prep: "practicar entrevista"', () => entrevistaPrepRe.test('practicar entrevista para mañana'));

const cityKwRe = /\w{3,}\s+(?:en|por)\s+\w{3,}/;
const negFilterRe = /(carta|entrevista|mejorar|crear|subir|foto|ayuda|hola|gracias|adios|trabajado|trabaj[éeáa]|trabajaba|experiencia|no\s+puedo|cargar\s+peso|espalda|dolor|lesi[oó]n|baja\s+m[ée]dica|salario|sueldo|m[ií]nimo|smi|cu[aá]nto|cuesta|vale|cobra|gana|derecho|paro|sepe|finiquito|vacaciones|despido|indemnizaci[oó]n|mercado\s+laboral|situaci[oó]n\s+laboral|perspectivas\s+laborales|c[oó]mo\s+est[aá]|hay\s+trabajo|posibilidades|emigrar|emigraci[oó]n)/i;

test('NO buscar: "mercado laboral en Alemania"', () => cityKwRe.test('mercado laboral en Alemania para enfermeros') && negFilterRe.test('mercado laboral en Alemania para enfermeros'));
test('NO buscar: "cómo está el mercado laboral"', () => negFilterRe.test('cómo está el mercado laboral en España'));
test('NO buscar: "cuánto gana diseñador UX"', () => negFilterRe.test('cuánto gana diseñador UX en España'));
test('NO buscar: "quiero emigrar a Alemania"', () => negFilterRe.test('quiero emigrar a Alemania'));
test('SÍ buscar: "camarero en Madrid"', () => cityKwRe.test('camarero en Madrid') && !negFilterRe.test('camarero en Madrid'));
test('SÍ buscar: "ingeniero de sonido en Barcelona"', () => cityKwRe.test('ingeniero de sonido en Barcelona') && !negFilterRe.test('ingeniero de sonido en Barcelona'));

// ═══════════════════════════════════════════════════════════════
// BLOQUE 2: extractJobTerm — regex de extracción de puesto
// ═══════════════════════════════════════════════════════════════
console.log('\n📋 BLOQUE 2: extractJobTerm regex');

const mDirectRe = /(?:^|\s)([a-záéíóúüñ][\sa-záéíóúüñ]+?)\s+(?:en|por)\s+\w+/i;
test('extractJobTerm: "ingeniero de sonido en Madrid"', () => {
  const m = mDirectRe.exec('ingeniero de sonido en Madrid');
  return m && m[1].trim() === 'ingeniero de sonido';
});
test('extractJobTerm: "busco camarero en Madrid" (sin ^)', () => {
  const m = mDirectRe.exec('busco camarero en Madrid');
  return m && m[1].trim() === 'busco camarero'; // luego se limpia el prefijo
});
test('extractJobTerm: "camarero en Tudela" (inicio)', () => {
  const m = mDirectRe.exec('camarero en Tudela');
  return m && m[1].trim() === 'camarero';
});
test('extractJobTerm: "desarrollador React en Madrid" (compuesto)', () => {
  const m = mDirectRe.exec('desarrollador React en Madrid');
  return m && m[1].trim() === 'desarrollador React';
});

// ═══════════════════════════════════════════════════════════════
// BLOQUE 3: Send-alerts — endpoint responde
// ═══════════════════════════════════════════════════════════════
console.log('\n📋 BLOQUE 3: send-alerts endpoint');

test('GET /api/push/send-alerts responde 200', async () => {
  if (!ALERTS_SECRET) {
    console.log('     ↳ se salta: define ALERTS_SECRET para comprobarlo');
    return true;
  }
  try {
    const r = await fetch(`${BASE}/api/push/send-alerts`, {
      headers: { Authorization: `Bearer ${ALERTS_SECRET}` }
    });
    const body = await r.json();
    return r.status === 200 && body.ok === true;
  } catch {
    return false;
  }
});

// ═══════════════════════════════════════════════════════════════
// BLOQUE 4: App responde HTTP 200
// ═══════════════════════════════════════════════════════════════
console.log('\n📋 BLOQUE 4: App health');

test('Homepage HTTP 200', async () => {
  try {
    const r = await fetch(BASE);
    return r.status === 200;
  } catch {
    return false;
  }
});

test('Guzzi page HTTP 200', async () => {
  try {
    const r = await fetch(`${BASE}/app/gusi`);
    return r.status === 200;
  } catch {
    return false;
  }
});


// ═══════════════════════════════════════════════════════════════
// BLOQUE SEO: las cabeceras que deciden si Google te rastrea
//
// POR QUÉ EXISTE ESTE BLOQUE. El 26 de mayo de 2026 se metió
// `Cache-Control: no-store` en todo el HTML para arreglar un problema de
// caché en el móvil. Eso le dice a Google que el contenido es efímero, así
// que bajó el rastreo y la web dejó de salir la primera al buscar
// "busca y curra". Estuvo así hasta el 16 de agosto: casi TRES MESES, y
// nadie se dio cuenta porque no había nada que lo vigilara.
//
// Estos cuatro checks son ese vigilante. Si alguien vuelve a poner
// no-store en la home, o mete un noindex, el despliegue falla aquí.
// ═══════════════════════════════════════════════════════════════
console.log('\n🔍 BLOQUE SEO: cabeceras y rastreo');

test('La home NO lleva no-store (si lo lleva, Google deja de rastrearla)', async () => {
  const r = await fetch(BASE);
  const cc = (r.headers.get('cache-control') || '').toLowerCase();
  if (cc.includes('no-store')) {
    console.log(`     ↳ cache-control recibido: ${cc}`);
    return false;
  }
  return true;
});

test('La home se puede cachear (public / s-maxage)', async () => {
  const r = await fetch(BASE);
  const cc = (r.headers.get('cache-control') || '').toLowerCase();
  return cc.includes('public') || cc.includes('s-maxage');
});

test('La home NO lleva noindex', async () => {
  const r = await fetch(BASE);
  const html = await r.text();
  const m = html.match(/<meta[^>]+name=["\']robots["\'][^>]*>/i);
  return !m || !/noindex/i.test(m[0]);
});

test('robots.txt permite el rastreo y declara el sitemap', async () => {
  const r = await fetch(`${BASE}/robots.txt`);
  const txt = await r.text();
  return /allow:\s*\//i.test(txt) && /sitemap:/i.test(txt) && !/disallow:\s*\/\s*$/im.test(txt);
});
test('robots.txt prohíbe /api/ a TODOS los bots, no solo a Google', async () => {
  // Un grupo de robots.txt no termina con una línea en blanco ni con un
  // comentario: termina con el siguiente "User-agent". Aquí los Disallow
  // estaban escritos bajo el bloque de Googlebot, así que Bing, Yandex y el
  // resto se quedaban con un "Allow: /" pelado y podían recorrer /api/ —
  // consultas reales y PDFs con Chromium en un servidor de dos núcleos.
  const r = await fetch(`${BASE}/robots.txt`);
  const txt = await r.text();

  // Trocear por grupos de User-agent, como hace un rastreador de verdad.
  const grupos = {};
  let actual = null;
  for (const linea of txt.split('\n')) {
    const l = linea.replace(/#.*$/, '').trim();
    if (!l) continue;
    const ua = l.match(/^user-agent:\s*(.+)$/i);
    if (ua) { actual = ua[1].trim(); grupos[actual] = grupos[actual] || []; continue; }
    if (actual) grupos[actual].push(l.toLowerCase());
  }

  const comodin = grupos['*'] || [];
  const faltan = ['/api/', '/app/', '/auth/'].filter(
    ruta => !comodin.some(l => l.startsWith('disallow:') && l.includes(ruta))
  );
  if (faltan.length) {
    console.log(`     ↳ el grupo "*" no prohíbe: ${faltan.join(', ')}`);
    return false;
  }
  return true;
});


// ═══════════════════════════════════════════════════════════════
// BLOQUE ENVÍOS: los candados de la cadena de CV
// ═══════════════════════════════════════════════════════════════
// El 8 de agosto de 2026 un envío murió con "Cannot read properties of
// null (reading 'replace')" y el usuario nunca se enteró: la pantalla le
// había dicho que su CV salía. La causa era una línea que hacía
// .replace() sobre profiles.full_name, que puede venir a null — y once
// de los veinticuatro perfiles de producción lo tenían así.
//
// Estos candados leen el código fuente, no la web, porque el fallo vive
// ahí. Si alguien vuelve a tocar el nombre sin red, o a contar la cuota
// por su cuenta, el despliegue se para aquí.
// ═══════════════════════════════════════════════════════════════
console.log('\n📮 BLOQUE ENVÍOS: la cadena de CV');

const leerFuente = (p) => { try { return readFileSync(p, 'utf-8'); } catch { return ''; } };

test('El nombre del usuario nunca se usa a pelo en el worker', () => {
  const src = leerFuente('lib/cv-sender/worker.ts');
  if (!src) { console.log('     ↳ no se pudo leer lib/cv-sender/worker.ts'); return false; }
  // Nada de full_name suelto fuera del tipo y del SELECT: para eso está `nombre`.
  // Se exceptúa la línea que precisamente calcula `nombre`, que es el único
  // sitio donde tocar full_name directamente es lo correcto — sin esta excusa,
  // el candado saltaba contra el propio arreglo.
  const crudos = src.split('\n').filter(l =>
    l.includes('userProfile.full_name')
    && !l.trim().startsWith('//')
    && !l.includes('const nombre ='));
  if (crudos.length) {
    console.log('     ↳ ' + crudos.length + ' uso(s) directo(s) de userProfile.full_name; usa la variable nombre');
    return false;
  }
  return src.includes('const nombre =') && src.includes('"Candidato"');
});

test('El tipo del perfil admite que full_name venga a null', () => {
  return /full_name:\s*string\s*\|\s*null/.test(leerFuente('lib/cv-sender/worker.ts'));
});

test('La cuota se cuenta con una sola lista de estados', () => {
  const ficheros = ['lib/cv-sender/rate-limiter.ts', 'app/api/user/stats/route.ts',
                    'app/api/dashboard/route.ts', 'app/api/au-pair/send/route.ts'];
  const sueltos = [];
  for (const p of ficheros) {
    for (const l of leerFuente(p).split('\n')) {
      // Una lista escrita a mano se salta el criterio común: así fue como la
      // pantalla decía "te quedan 3" y el envío contestaba "límite alcanzado".
      if (/\.in\(\s*["']status["']\s*,\s*\[/.test(l)) sueltos.push(p + ': ' + l.trim().slice(0, 55));
    }
  }
  if (sueltos.length) { sueltos.forEach(x => console.log('     ↳ ' + x)); return false; }
  return true;
});

test('"visto" y "respondido" gastan cuota (si no, se regenera sola)', () => {
  const src = leerFuente('lib/cv-sender/rate-limiter.ts');
  const m = src.match(/ESTADOS_QUE_GASTAN_CUOTA\s*=\s*\[([^\]]+)\]/);
  if (!m) { console.log('     ↳ no existe ESTADOS_QUE_GASTAN_CUOTA'); return false; }
  // "entregado" lo pone el aviso de Resend al llegar el correo: faltaba y un CV
  // entregado dejaba de contar (30 sep 2026).
  const faltan = ['enviado', 'pendiente', 'entregado', 'visto', 'respondido'].filter(e => !m[1].includes(e));
  if (faltan.length) { console.log('     ↳ faltan estados: ' + faltan.join(', ')); return false; }
  // Y estos NO deben estar: lo que no salió o no llegó no gasta cuota.
  return !m[1].includes('fallido') && !m[1].includes('cancelado') && !m[1].includes('rebotado');
});

test('Las tablas de CV se piden a la base propia, no a Supabase', () => {
  // user_cvs y "CV" viven en buscaycurra-db, no en Supabase: alli devuelven un
  // 404 seco. Preguntar por ellas con supabase.from(...) no da error, da lista
  // vacia — y eso se traduce en "no tienes CV". Once de los veinticuatro
  // usuarios tenian su CV hecho en el editor y la aplicacion les decia que lo
  // subieran. Lo peor: ese fallo ya se habia arreglado una vez, contra la base
  // equivocada, asi que el arreglo no tocaba nada.
  const malas = [];
  const dirs = ['app/api', 'lib'];
  const recorrer = (d) => {
    let entradas = [];
    try { entradas = readdirSync(d, { withFileTypes: true }); } catch { return; }
    for (const e of entradas) {
      const p = d + '/' + e.name;
      if (e.isDirectory()) { recorrer(p); continue; }
      if (!/\.tsx?$/.test(e.name)) continue;
      for (const l of leerFuente(p).split('\n')) {
        if (/\.from\(\s*["'](user_cvs|CV)["']\s*\)/.test(l) && !l.trim().startsWith('//')) {
          malas.push(p + ': ' + l.trim().slice(0, 55));
        }
      }
    }
  };
  dirs.forEach(recorrer);
  if (malas.length) { malas.forEach(x => console.log('     ↳ ' + x)); return false; }
  return true;
});

test('No se puede encolar dos veces a la misma empresa', () => {
  const src = leerFuente('lib/cv-sender/tracker.ts');
  // "pendiente" tiene que contar, y hay que tratarlo aparte: su sent_at es null,
  // y la resta de fechas daba NaN, que en la comparación dejaba pasar el envío.
  // Desde el 3 oct 2026 usa ESTADOS_QUE_GASTAN_CUOTA, que incluye "pendiente"
  // (lo vigila la prueba de la cuota).
  return (/\.in\("status",\s*\["pendiente"/.test(src) || src.includes('.in("status", ESTADOS_QUE_GASTAN_CUOTA)'))
    && src.includes('status === "pendiente"');
});
test('Ninguna pantalla llama sin token a un endpoint que exige la cabecera', () => {
  // EL FALLO QUE VIGILA. /api/cv/extraer exige "Authorization" y sin ella
  // devuelve 401. El editor de currículum y Guzzi lo llamaban sin la cabecera,
  // así que el autorrelleno no se ejecutaba nunca: el usuario subía su PDF,
  // leía "✅ PDF procesado" y los campos seguían vacíos. Lo mismo pasaba con el
  // perfil de Au Pair: guardar sí llevaba token, cargar no, o sea que se
  // guardaba bien y al volver aparecía en blanco.
  //
  // OJO CON EL FALSO POSITIVO. Solo cuentan los endpoints que leen la cabecera
  // A PELO. Los que usan getUserId() aceptan también la cookie de sesión, así
  // que desde el navegador funcionan sin token — marcarlos sería ruido.
  const soloCabecera = new Set();
  const recorrer = (dir, fn) => {
    let entradas = [];
    try { entradas = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entradas) {
      const p = dir + '/' + e.name;
      if (e.isDirectory()) recorrer(p, fn); else fn(p, e.name);
    }
  };

  recorrer('app/api', (p, nombre) => {
    if (nombre !== 'route.ts') return;
    const src = leerFuente(p);
    if (/headers\.get\(\s*["']Authorization["']\s*\)/.test(src)
        && !/getUserId\s*\(/.test(src)
        && /status:\s*401/.test(src)) {
      soloCabecera.add(p.replace(/^app/, '').replace(/\/route\.ts$/, ''));
    }
  });

  // Excepciones comprobadas contra producción, con su motivo.
  const excusadas = new Set([
    // El GET es público (devuelve 200 sin token, verificado); solo el POST de
    // publicar reseña pide sesión, y ese sí la manda.
    '/api/reviews',
  ]);

  const rotos = [];
  for (const raiz of ['app', 'components']) {
    recorrer(raiz, (p, nombre) => {
      if (p.startsWith('app/api/') || !/\.tsx?$/.test(nombre)) return;
      const src = leerFuente(p);
      if (!src.includes('"use client"')) return;
      const lineas = src.split('\n');
      for (let i = 0; i < lineas.length; i++) {
        const m = lineas[i].match(/fetch\(\s*[`"'](\/api\/[^`"'?]+)/);
        if (!m) continue;
        const ruta = m[1].replace(/\/$/, '');
        if (!soloCabecera.has(ruta) || excusadas.has(ruta)) continue;
        if (!/Authorization/.test(lineas.slice(i, i + 8).join(' '))) {
          rotos.push(`${p}:${i + 1} → ${ruta}`);
        }
      }
    });
  }

  if (rotos.length) { rotos.forEach(r => console.log('     ↳ ' + r)); return false; }
  return true;
});
test('La subida de PDF no se fía solo de file.type (el iPhone lo manda vacío)', () => {
  // Cuando el fichero se elige desde Archivos o iCloud Drive, iOS entrega
  // file.type VACÍO. Comparar contra "application/pdf" a secas rechazaba el
  // currículum antes de subirlo: el usuario de iPhone veía "Solo se aceptan
  // archivos PDF" con un PDF válido, y no llegaba ni a la extracción de datos.
  const malos = [];
  for (const p of ['app/app/curriculum/Content.tsx', 'components/GusiChat.tsx']) {
    const src = leerFuente(p);
    if (/file\.type\s*!==\s*["']application\/pdf["']/.test(src)) {
      malos.push(p + ': compara file.type a pelo, sin mirar la extensión');
    }
    if (!/\.pdf\$\/i\.test\(file\.name\)/.test(src)) {
      malos.push(p + ': no acepta por extensión .pdf');
    }
  }
  if (malos.length) { malos.forEach(m => console.log('     ↳ ' + m)); return false; }
  return true;
});

test('La intención de cursos va ANTES de la regla genérica de búsqueda', () => {
  // La regla genérica ("algo EN algún sitio" → buscar) se traga casi todo. Si
  // la de cursos va después, "curso de carretillero en Pamplona" acaba
  // buscando OFERTAS de carretillero en vez de formación.
  const src = leerFuente('lib/guzzi/intents.ts');
  const iCursos = src.indexOf('return "buscar_cursos"');
  const iGenerica = src.indexOf('return "buscar";', src.indexOf('OTRO_TEMA.test(t)'));
  if (iCursos === -1) { console.log('     ↳ no existe la intención buscar_cursos'); return false; }
  if (iGenerica === -1) { console.log('     ↳ no se encuentra la regla genérica'); return false; }
  if (iCursos > iGenerica) {
    console.log('     ↳ la regla de cursos está DESPUÉS de la genérica: se la come');
    return false;
  }
  return true;
});

test('Hay forma de volver a Inicio desde cualquier pantalla', () => {
  // /app/bienvenida no estaba en ningún menú: se entraba, se empezaba a
  // navegar y esa pantalla se perdía sin retorno posible.
  const src = leerFuente('components/AppNavWrapper.tsx');
  const fallos = [];
  if (!/href="\/app\/bienvenida"/.test(src)) {
    fallos.push('no hay ningún enlace a /app/bienvenida en la navegación');
  }
  // Y no vale solo dentro del menú desplegable: tiene que verse sin abrir nada
  const barra = src.slice(src.indexOf('height: "56px"'), src.indexOf('Menu overlay'));
  if (!/\/app\/bienvenida/.test(barra)) {
    fallos.push('el enlace a inicio no está en la barra superior, solo en el menú');
  }
  if (fallos.length) { fallos.forEach(f => console.log('     ↳ ' + f)); return false; }
  return true;
});

test('El autoguardado del CV espera a que el CV esté cargado (si no, lo borra)', () => {
  // El autoguardado arranca en cuanto hay userId, que se pone nada más
  // recuperar la sesión — mucho antes de que llegue el CV guardado, que es
  // otra petición. Sin el guard de cvCargado, el temporizador de 3 s disparaba
  // con el formulario vacío y escribía ese vacío ENCIMA del CV bueno.
  //
  // Pasó de verdad: una cuenta real se quedó sin nombre ni teléfono, solo con
  // el email. En un servidor con 85% de CPU robada, que una carga tarde más de
  // 3 s es lo normal, no la excepción.
  const src = leerFuente('app/app/curriculum/Content.tsx');
  const fallos = [];
  if (!/const \[cvCargado, setCvCargado\]/.test(src)) {
    fallos.push('falta el estado cvCargado');
  }
  if (!/setCvCargado\(true\)/.test(src)) {
    fallos.push('nunca se marca el CV como cargado');
  }
  // El efecto de autoguardado tiene que comprobarlo antes de programar el guardado
  const efecto = src.match(/if \(!userId[^)]*\) return;[\s\S]{0,700}?guardarCV\(\)/);
  if (!efecto || !/cvCargado/.test(efecto[0])) {
    fallos.push('el autoguardado no comprueba cvCargado antes de guardar');
  }
  // El guardado AL SALIR (pagehide/visibilitychange) tampoco puede escribir un
  // formulario vacio: solo manda algo si el efecto de arriba, que si comprueba
  // cvCargado, lo marco como pendiente.
  if (!efecto || !/pendienteRef\.current = true/.test(efecto[0]) || !/if \(!pendienteRef\.current \|\| !datosAGuardarRef\.current\) return;/.test(src)) {
    fallos.push('el guardado al salir no depende del autoguardado protegido');
  }
  if (fallos.length) { fallos.forEach(f => console.log('     ↳ ' + f)); return false; }
  return true;
});



// ═══════════════════════════════════════════════════════════════
// RESULTADO
// ═══════════════════════════════════════════════════════════════
// ═══════════════════════════════════════════════════════════════
// BLOQUE NOTIFICACIONES: que pulsar una notificación haga algo
//
// POR QUÉ EXISTE. Las notificaciones tenían DOS resolvedores de destino
// duplicados —uno en la campana y otro en la página— que fueron divergiendo, y
// los dos devolvían null cuando no reconocían el tipo. El componente hacía
// entonces `if (!url) return`: el usuario pulsaba y NO PASABA NADA. Sin error,
// sin aviso, sin ir a ninguna parte.
//
// Lo sufrió el tipo "curso": guardaba su destino en datos.url y ninguno de los
// dos resolvedores leía ese campo.
//
// Estas comprobaciones son sobre el código fuente a propósito: la invariante
// que hay que proteger es "nunca un clic muerto", y eso se ve mejor en el
// fuente que reimplementando aquí una copia de la lógica que volvería a
// divergir, que es justo el fallo que estamos arreglando.
// ═══════════════════════════════════════════════════════════════
console.log('\n🔔 BLOQUE NOTIFICACIONES: ningún clic muerto');

// leerFuente ya existe más arriba y devuelve '' si el fichero no está.
const leer = leerFuente;

const destinoSrc = leer('lib/notificaciones/destino.ts');
const campanaSrc = leer('components/NotificationBell.tsx');
const paginaSrc  = leer('app/app/notificaciones/page.tsx');

test('existe el resolvedor compartido de destinos', () => destinoSrc.length > 0);
test('el resolvedor devuelve string, nunca null', () =>
  /export function destinoDeNotificacion\([^)]*\):\s*string/.test(destinoSrc));
test('el resolvedor tiene red de seguridad final', () =>
  destinoSrc.includes('return "/app/notificaciones"'));
test('el resolvedor respeta datos.url', () => destinoSrc.includes('datos.url'));
test('el resolvedor entiende job_id y jobId', () =>
  destinoSrc.includes('datos.job_id') && destinoSrc.includes('datos.jobId'));
test('la campana usa el resolvedor compartido', () =>
  campanaSrc.includes('destinoDeNotificacion'));
test('la página usa el resolvedor compartido', () =>
  paginaSrc.includes('destinoDeNotificacion'));
test('la campana no tiene clics muertos', () => !/if \(!url\) return/.test(campanaSrc));
test('la página no tiene clics muertos', () => !/if \(url\) router\.push/.test(paginaSrc));


// ═══════════════════════════════════════════════════════════════
// BLOQUE INTENTS NUEVOS: que la pregunta llegue al modelo
//
// POR QUE EXISTE. Probado contra Guzzi en produccion: "cobro el paro y me voy
// a Alemania, lo pierdo?" se clasificaba como busqueda de empleo y contestaba
// "que puesto buscas?". Y "mando el CV a una empresa de Londres, le pongo
// foto?" devolvia la ficha de una tienda de Covent Garden.
//
// Las instrucciones del prompt sobre el U2 y sobre la foto no llegaban a
// usarse NUNCA en esas preguntas: el enrutador contestaba antes. Un prompt
// puede estar perfecto y no servir de nada si la pregunta no llega hasta el.
//
// La primera version del arreglo TAMPOCO funciono, porque puse las reglas
// nuevas por debajo de las genericas. Estas comprobaciones vigilan el ORDEN,
// que es lo que fallaba.
// ═══════════════════════════════════════════════════════════════
console.log("");
console.log("🧭 BLOQUE INTENTS: el enrutador no se traga las preguntas");

const intentsSrc = leerFuente("lib/guzzi/intents.ts");
const posParo = intentsSrc.indexOf('return "paro_europeo"');
const posCv = intentsSrc.indexOf('return "cv_por_pais"');
const posBuscarGenerico = intentsSrc.indexOf('(busco|buscar|necesito|quiero).*(trabajo|empleo|oferta|puesto)');
const posInfoEmpresa = intentsSrc.indexOf('return "info_empresa"');

test("existe el intent paro_europeo", () => posParo > 0);
test("existe el intent cv_por_pais", () => posCv > 0);
test("paro_europeo va ANTES de la regla generica de buscar", () =>
  posParo > 0 && posBuscarGenerico > 0 && posParo < posBuscarGenerico);
test("cv_por_pais va ANTES de info_empresa", () =>
  posCv > 0 && posInfoEmpresa > 0 && posCv < posInfoEmpresa);

// ─────────────────────────────────────────────────────────────────────────
// Y AHORA EJECUTANDO LA FUNCION DE VERDAD, QUE ES LA LECCION.
//
// Las cuatro comprobaciones de arriba solo miran POSICIONES DE TEXTO en el
// fichero. Pasaron en verde durante dos dias mientras la regla del paro estaba
// MUERTA: las expresiones llevaban el byte de retroceso (0x08) donde tenia que
// ir la secuencia \b de limite de palabra. Ningun texto humano contiene ese
// byte, asi que la condicion era siempre falsa. El texto estaba en su sitio y
// el orden era el correcto; lo unico que no funcionaba era el codigo.
//
// Una comprobacion que no ejecuta lo que vigila no vigila nada. Estas si lo
// ejecutan: se compila intents.ts con esbuild y se le pasan frases reales.
// ─────────────────────────────────────────────────────────────────────────
test("detectIntent CLASIFICA BIEN frases reales (no solo existe el texto)", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-intents.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/guzzi/intents.ts", "--bundle",
      "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
      { stdio: "pipe", shell: true });
    const { detectIntent } = await import(`../${salida}`);
    const casos = [
      // El caso exacto que estuvo roto: se iba a "buscar" y contestaba
      // "¿que puesto buscas?" a quien preguntaba si pierde el paro.
      ["estoy cobrando el paro y me quiero ir a Alemania a buscar trabajo, lo pierdo?", "paro_europeo"],
      ["quiero buscar trabajo en Alemania sin perder el paro", "paro_europeo"],
      ["puedo mantener la prestacion si busco empleo en Irlanda", "paro_europeo"],
      ["necesito el U2 para buscar trabajo en Holanda", "paro_europeo"],
      // Y que no se haya vuelto tan glotona que se coma las busquedas normales.
      ["camarero en Madrid", "buscar"],
      ["ingeniero de sonido en Barcelona", "buscar"],
      // Auditoria del 29 sep 2026: las tres se iban a "buscar ofertas" o a
      // charla vaga. La primera es la frase exacta que le fallo a Michel.
      ["quiero echar el curriculum en la papelera de buñuel", "info_empresa"],
      ["¿qué papeles necesito para trabajar en Alemania?", "papeles_pais"],
      ["¿me compensa ir a trabajar a Zaragoza desde Tudela?", "desplazamiento"],
      ["hola, busco trabajo de camarero en Tudela", "buscar"],
      // 10 oct 2026: sin nombrar "papeles" acababa buscando negocios en
      // "Alemania de enfermera".
      ["¿Qué necesito para trabajar en Alemania de enfermera?", "papeles_pais"],
      ["¿Qué necesito para trabajar de camarero en Pamplona?", "buscar"],
      // 8 dic 2026: "¿qué es…?" buscaba una empresa con ese nombre y contestaba
      // con una pescadería o una ETT de Madrid. Son preguntas para la IA.
      ["¿Qué es un ERTE?", "chat"],
      ["¿Qué es la vida laboral?", "chat"],
      ["¿Qué es mejor, un contrato fijo discontinuo o uno temporal?", "chat"],
      ["¿Qué es finiquito?", "chat"],
      // Y la de verdad por una empresa sigue siéndolo.
      ["¿Qué es Mercadona?", "info_empresa"],
    ];
    const fallos = casos.filter(([frase, esperado]) => detectIntent(frase) !== esperado);
    if (fallos.length) {
      for (const [frase, esperado] of fallos) {
        console.log(`     ↳ "${frase.slice(0, 50)}" deberia ser ${esperado} y da ${detectIntent(frase)}`);
      }
    }
    try { unlinkSync(salida); } catch { /* da igual */ }
    return fallos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar intents.ts: ${e.message?.slice(0, 80)}`);
    return false;
  }
});

// Auditoria del 3 oct 2026: un "vale", "ok gracias" o "si, pero luego" con un
// 📍 o la palabra "bar" (dentro de "Barcelona") en el historial mandaba el CV
// a una empresa que nadie habia elegido. Solo vale un si a la propuesta que
// Guzzi acaba de hacer, y con varios negocios tiene que decir cual.
test("Guzzi solo manda el CV a un negocio si se lo acaba de proponer y elige cual", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salidas = [".sello-intents2.cjs", ".sello-envio-local.cjs"];
  try {
    for (const [entrada, salida] of [["lib/guzzi/intents.ts", salidas[0]], ["lib/guzzi/envio-local.ts", salidas[1]]]) {
      execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node",
        `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    }
    const { detectIntent } = await import(`../${salidas[0]}?${Date.now()}`);
    const local = await import(`../${salidas[1]}?${Date.now()}`);
    const fallos = [];
    const MANDA = "send_cv_local_confirm";
    // 1. Sin propuesta (un listado de ofertas normal): nada manda el CV.
    const ofertas = [{ role: "user", text: "camarero en barcelona" },
      { role: "gusi", text: "5 ofertas de camarero en Barcelona:\n🏢 Bar Centro\n📍 Barcelona\n⭐ 92%\nSin embargo hay mas." }];
    for (const f of ["vale", "ok gracias", "perfecto", "si pero luego", "ok no lo mandes", "la primera", "opcion 2", "sí"]) {
      if (detectIntent(f, [...ofertas, { role: "user", text: f }]) === MANDA) fallos.push(`sin propuesta "${f}" manda el CV`);
    }
    // 2. Con la propuesta de verdad, justo antes.
    const texto = local.textoNegociosLocales([{ nombre: "Bar Diamante", web: "https://www.bardiamante.es/" },
      { nombre: "Restaurante El Choko" }, { nombre: "Cafetería Delicias" }], "Tudela", "camarero");
    const conPropuesta = [{ role: "user", text: "camarero en tudela" }, { role: "gusi", text: texto }];
    const casos = [["la 2", 1], ["sí, al Diamante", 0], ["mándalo a delicias", 2], ["sí", null], ["vale", null],
      ["ok gracias", "no"], ["si pero luego", "no"], ["no, mejor no", "no"], ["vale, ahora busca de cocinero en tudela", "no"]];
    for (const [f, esperado] of casos) {
      const h = [...conPropuesta, { role: "user", text: f }];
      const intent = detectIntent(f, h);
      if (esperado === "no") { if (intent === MANDA) fallos.push(`"${f}" manda el CV`); continue; }
      if (intent !== MANDA) { fallos.push(`"${f}" deberia contestar a la propuesta y da ${intent}`); continue; }
      const elegido = local.negocioElegido(f, local.propuestaPendiente(h).negocios);
      if (elegido !== esperado) fallos.push(`"${f}" elige ${elegido} y deberia ser ${esperado}`);
    }
    // 3. Una propuesta de hace dos turnos ya no cuenta.
    if (detectIntent("la 2", [...conPropuesta, { role: "user", text: "y de cocinero?" }, { role: "user", text: "la 2" }]) === MANDA) {
      fallos.push("una propuesta antigua todavia manda el CV");
    }
    // 4. Se lee de vuelta lo que se enseña: ciudad, puesto y web del negocio.
    const leida = local.propuestaPendiente(conPropuesta);
    if (leida?.ciudad !== "Tudela" || leida?.puesto !== "camarero" || leida?.negocios[0].web !== "http://www.bardiamante.es") {
      fallos.push(`la lista no se lee bien: ${JSON.stringify(leida).slice(0, 80)}`);
    }
    fallos.forEach((f) => console.log(`     ↳ ${f}`));
    return fallos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    for (const s of salidas) { try { unlinkSync(s); } catch { /* da igual */ } }
  }
});
// 13 nov 2026, la conversación real de Michel del día 12 (cuenta de empresa):
// "1" mandó a Labarga, pero "mándalos a los otros" buscó de nuevo ("no me sale
// nada"), "no, que lo mandes a los otros dos que faltaban" lo contestó la IA
// diciendo que no podía enviar desde el chat, y un "2" con un mensaje en medio
// ya no se entendía. Y "¿entonces para qué me enseñas ofertas que no puedo
// mandar?" volvía a buscar negocios, en otra ciudad.
test("Guzzi entiende 'mándalos', 'a los otros', '1 y 3' y 'a todos', y no confunde una queja con una búsqueda", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salidas = [".sello-intents5.cjs", ".sello-envio-local2.cjs"];
  try {
    for (const [entrada, salida] of [["lib/guzzi/intents.ts", salidas[0]], ["lib/guzzi/envio-local.ts", salidas[1]]]) {
      execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node",
        `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    }
    const { detectIntent } = await import(`../${salidas[0]}?${Date.now()}`);
    const L = await import(`../${salidas[1]}?${Date.now()}`);
    const MANDA = "send_cv_local_confirm";
    const lista = L.textoNegociosLocales([{ nombre: "Almacenes Labarga S.L." }, { nombre: "Tudefrigo Logística S L" }, { nombre: "De Heus Tudela" }], "Tudela", "Carretillero");
    const base = [{ role: "user", text: "Búscame ofertas en Tudela" }, { role: "gusi", text: lista }];
    const hecho1 = [{ role: "user", text: "1" }, { role: "gusi", text: "📤 **Hecho.** Tu CV va de camino a **Almacenes Labarga S.L.** (expo@labarga.com)." }];
    const sinCorreo1 = [{ role: "user", text: "1" }, { role: "gusi", text: "No he encontrado un correo fiable de **Almacenes Labarga S.L.**, y no quiero mandar tu CV." }];
    const fallos = [];
    const caso = (texto, extra, esperado) => {
      const h = [...base, ...extra, { role: "user", text: texto }];
      const intent = detectIntent(texto, h);
      if (esperado === null) { if (intent === MANDA) fallos.push(`"${texto}" manda el CV`); return; }
      if (intent !== MANDA) { fallos.push(`"${texto}" no manda (da ${intent})`); return; }
      const p = L.propuestaPendiente(h);
      const el = L.negociosElegidos(texto, p).map((i) => p.negocios[i].nombre.split(" ")[0]);
      if (el.join(",") !== esperado) fallos.push(`"${texto}" elige ${el.join(",")} y debía ser ${esperado}`);
    };
    caso("Mándalos años otros", hecho1, "Tudefrigo,De");
    caso("No que lo mandes a los otros dos que faltaban", hecho1, "Tudefrigo,De");
    caso("2", sinCorreo1, "Tudefrigo");
    caso("a todos", [], "Almacenes,Tudefrigo,De");
    caso("1 y 3", [], "Almacenes,De");
    caso("mándalos a los 2 que faltan", hecho1, "Tudefrigo,De");
    caso("vale", hecho1, null);
    caso("ok gracias", [], null);
    caso("vale, ahora busca de cocinero en tudela", [], null);
    caso("¿y de cocinero?", hecho1, null);
    // El chat: queja → IA; "¿hay más?" → las siguientes; el puesto del CV, limpio.
    const chat = leerFuente("app/api/gusi/chat/route.ts");
    if (!chat.includes('if (intent === "buscar" && !enModoCV && esPreguntaOQueja(message)) intent = "chat";')) fallos.push("una queja sigue siendo una búsqueda");
    if (!chat.includes("if (!enModoCV && pideMasOfertas(message))")) fallos.push("'¿hay más ofertas?' no enseña las siguientes");
    if (!chat.includes("extractedJob || puestoSencillo(cvParsed?.ultimoPuesto)")) fallos.push("se busca con el título entero del CV");
    if (!chat.includes("const posiciones = negociosElegidos(message, propuesta);")) fallos.push("el chat no manda a varios negocios");
    if (!chat.includes("contextoDelPlan(userId, accesoGuzzi),") || !/saber\}` : ""\) \+ plan/.test(chat)) fallos.push("la IA no sabe lo que le deja su plan");
    if (!chat.includes("historialSinElDeAhora")) fallos.push("el mensaje de ahora le llega dos veces a la IA");
    if (!/console\.log\(`\[Guzzi\] \$\{Date\.now\(\) - inicio\} ms/.test(chat)) fallos.push("no se mide lo que tarda cada respuesta");
    if (!chat.includes("const porConsulta = await Promise.all(")) fallos.push("las consultas a Google siguen en fila");
    const prompt = leerFuente("lib/guzzi/prompts.ts");
    if (prompt.includes('Si pide "mándalo a todas": que pulse') || !prompt.includes("Nunca le digas que desde el chat no se puede")) fallos.push("las instrucciones siguen diciendo que el chat no envía");
    fallos.forEach((f) => console.log(`     ↳ ${f}`));
    return fallos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    for (const s of salidas) { try { unlinkSync(s); } catch { /* da igual */ } }
  }
});

// Auditoria del 3 oct 2026: la regla de cursos se tragaba a quien hablaba de su
// oficio ("carretillero en Tudela", "cuanto cobra un carretillero", "soy
// carretillero"), "borrar mis datos" iba al editor del CV, las cartas de au
// pair a la carta generica, "en la Rioja" no buscaba, y lo que la persona
// contaba despues de "dime que quieres poner y te lo redacto" acababa en cursos.
test("Guzzi entiende oficio, cuenta, au pair, articulos y el texto para el CV", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-intents3.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/guzzi/intents.ts", "--bundle", "--format=cjs", "--platform=node",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const { detectIntent } = await import(`../${salida}?${Date.now()}`);
    const NO = (x) => "!" + x;
    const casos = [
      ["ofertas de carretillero en pamplona", "buscar"], ["carretillero en tudela", "buscar"],
      ["camionero con carnet c en zaragoza", "buscar"], ["cuanto cobra un carretillero", NO("buscar_cursos")],
      ["soy carretillero", NO("buscar_cursos")], ["tengo el curso de carretillero", NO("buscar_cursos")],
      ["mi carnet de conducir esta caducado", NO("buscar_cursos")],
      ["curso de carretillero en Pamplona", "buscar_cursos"], ["necesito el de manipulador", "buscar_cursos"],
      ["busco formacion de soldador", "buscar_cursos"], ["busco trabajo de profesor de cursos de ingles", "buscar"],
      ["tengo curso de carretillero, añadelo a mi curriculum", "editar_cv"], ["quita mi foto del cv", "editar_cv"],
      ["borrar mis datos", "cuenta"], ["cancelar suscripcion", "cuenta"], ["cambiar mi contraseña", "cuenta"],
      ["carta para au pair en alemania", "carta_au_pair"], ["vendimia en la rioja", "buscar"],
      ["voy a mandar mi CV a una empresa de Londres, le pongo foto?", "cv_por_pais"],
    ];
    const editor = { role: "gusi", text: "👉 [Abrir el editor de CV](/app/curriculum)\n\nDime qué quieres poner y te lo redacto." };
    const tras = [
      ["carretillero en Logística Ribera, de 2022 a 2025, cargaba camiones y preparaba pedidos", "redactar_cv"],
      ["vale gracias", NO("redactar_cv")], ["busco trabajo de camarero en Tudela", "buscar"],
    ];
    const fallos = [];
    const mira = (f, esperado, r) => {
      const ok = esperado.startsWith("!") ? r !== esperado.slice(1) : r === esperado;
      if (!ok) fallos.push(`"${f.slice(0, 45)}" da ${r} (esperado ${esperado})`);
    };
    for (const [f, e] of casos) mira(f, e, detectIntent(f, [{ role: "user", text: f }]));
    for (const [f, e] of tras) mira(f, e, detectIntent(f, [{ role: "user", text: "cambiar mi cv" }, editor, { role: "user", text: f }]));
    fallos.forEach((f) => console.log(`     ↳ ${f}`));
    const chat = leerFuente("app/api/gusi/chat/route.ts");
    return fallos.length === 0 && chat.includes('preIntent === "redactar_cv"') && chat.includes('preIntent === "cuenta"');
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
});

// Auditoria del 14 oct 2026 ("¿por qué se rompe tanto Guzzi?"), sobre 474
// mensajes reales. Las frases de aquí son parecidas a las reales, no copias.
//  1. Las instrucciones fijas (32.000 caracteres) no cabían en el plan
//     gratuito de Groq (8.000 tokens por minuto): Groq daba 413 a TODAS las
//     conversaciones gratuitas y todo dependía del respaldo de pago.
//  2. Le pedían decir "Dame un segundo que te busco…" sin buscar nada.
//  3. "Mándalo a todas" buscaba en Google una empresa llamada "Todas".
//  4. Los atajos del chat (envío automático, entrevista, foto, au pair) caían
//     donde no tocaba.
test("Guzzi cabe en el plan gratuito y no promete búsquedas que no hace", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-prompts.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/guzzi/prompts.ts", "--bundle", "--format=cjs", "--platform=node",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const p = await import(`../${salida}?${Date.now()}`);
    const fallos = [];
    if (!(p.PROMPT_BASE.length < 8000)) fallos.push(`el núcleo mide ${p.PROMPT_BASE.length} caracteres (máximo 8.000)`);
    // Una conversación que toca todos los temas a la vez no puede pasarse.
    const todo = "me han despedido y cobro el paro, quiero irme a Alemania de au pair, cuánto se cobra, tengo una entrevista, mi cv y un curso";
    const temas = p.temasParaLaConversacion ? p.temasParaLaConversacion(todo, []) : "x".repeat(99999);
    if (temas.length > 9000) fallos.push(`los temas suman ${temas.length} caracteres (máximo 9.000)`);
    if (p.temasParaLaConversacion && !p.temasParaLaConversacion("me han despedido, qué me toca de finiquito?").includes("Finiquito")) {
      fallos.push("una pregunta de despido no lleva el bloque de derechos");
    }
    if (p.temasParaLaConversacion && p.temasParaLaConversacion("hola").length > 0) fallos.push("un saludo carga temas");
    const completo = p.PROMPT_BASE + Object.values(p.TEMAS || {}).map((t) => t.texto).join("\n");
    if (/Dame un segundo que te busco|D[ée]jame buscar las \[/.test(completo)) fallos.push("sigue pidiendo prometer búsquedas");
    if (!/NUNCA digas "voy a buscar"/.test(p.PROMPT_BASE)) fallos.push("falta la regla de no prometer búsquedas");
    if (/1\.231 €|16 pagas/.test(completo) || !completo.includes("1.221 € al mes brutos en 14 pagas")) fallos.push("el SMI de 2026 no es el de la ficha de derechos");
    if (!completo.includes("el limite del tratado es DIARIO")) fallos.push("se perdió el límite diario del au pair");
    fallos.forEach((f) => console.log(`     ↳ ${f}`));
    const chat = leerFuente("app/api/gusi/chat/route.ts");
    // Y que si vuelve a pasar, el centinela lo vea: el chat cuenta cada caso en
    // Redis y el centinela lo lee cada mañana.
    const ruta = chat.includes("temasParaLaConversacion(message") && chat.includes("PROMPT_MODO_CV")
      && /voy a buscar\|d\[ée\]jame buscar/.test(chat)
      && chat.includes('contarFalloGuzzi("sin-ia")') && chat.includes('contarFalloGuzzi("groq-413")')
      // El modelo principal (16 oct 2026): gpt-5.6-luna antes que Groq.
      && chat.indexOf('model: "gpt-5.6-luna"') > 0
      && chat.indexOf('model: "gpt-5.6-luna"') < chat.indexOf('model: "openai/gpt-oss-120b"')
      && leerFuente("app/api/admin/centinela/route.ts").includes("guzzi:fallo:${t}:${d}");
    if (!ruta) console.log("     ↳ el chat no usa los temas, el modo CV, la red de seguridad de 'voy a buscar' o los contadores del centinela");
    return fallos.length === 0 && ruta;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
});


// 16 oct 2026, antes de enseñarlo en el consorcio: la foto se quedaba
// "cargando" y nunca llegaba al servidor. En iPhone el timeout de
// getCurrentPosition no corre mientras el permiso está pendiente, y el envío no
// tenía tiempo máximo. Y "búscame la peluquería X" buscaba ofertas de
// peluquería en toda España en vez de ese negocio.
test("la cámara de Guzzi no espera a la ubicación para siempre y 'búscame la peluquería X' busca el negocio", async () => {
  const chat = leerFuente("components/GusiChat.tsx");
  const camara = chat.includes("new Promise<null>((resolve) => setTimeout(() => resolve(null), 4000))")
    && /fetch\("\/api\/gusi\/analyze-image"[\s\S]{0,400}signal: corte\.signal/.test(chat);
  if (!camara) console.log("     ↳ la ubicación o el envío de la foto vuelven a no tener tope");
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-intents-peluqueria.cjs";
  let negocio = false;
  try {
    execFileSync("npx", ["esbuild", "lib/guzzi/intents.ts", "--bundle", "--format=cjs", "--platform=node",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const { detectIntent } = await import(`../${salida}?${Date.now()}`);
    negocio = detectIntent("búscame la peluquería Bella Imagen", []) === "info_empresa"
      && detectIntent("encuéntrame el bar La Parada", []) === "info_empresa"
      && detectIntent("busco trabajo de peluquera en Tudela", []) === "buscar";
    if (!negocio) console.log("     ↳ 'búscame la peluquería X' ya no busca el negocio");
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
  } finally {
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
  const ruta = leerFuente("app/api/gusi/chat/route.ts").includes("extractCity(message) || cvParsed?.ciudad");
  // La foto se ve en el chat (16 oct 2026) y no viaja a la IA en cada mensaje.
  const enElChat = chat.includes("<img src={m.foto}") && chat.includes(".map((m) => ({ ...m, foto: undefined }))");
  if (!enElChat) console.log("     ↳ la foto no se ve en el chat o se manda a la IA en cada mensaje");
  if (!ruta) console.log("     ↳ sin ciudad en el mensaje, el negocio ya no se busca en la ciudad del CV");
  return camara && negocio && ruta && enElChat;
});

// 16 oct 2026, después de enseñarlo en el Consorcio EDER: la foto de su tarjeta
// pedía "más información" estando el Consorcio a 0 km, un nombre escrito a mano
// no se buscaba, una botella de agua no daba las empresas del sector y "búscalo"
// se iba a la charla libre. Probado con 39 fotos (tarjetas, papeles escritos a
// mano, carteles, dibujos, productos, fachadas) desde Tudela con y sin GPS.
test("la cámara busca cualquier nombre cerca y el sector de más cerca a más lejos", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-camara.cjs";
  const fallos = [];
  try {
    execFileSync("npx", ["esbuild", "lib/camara/analizar-foto.ts", "--bundle", "--format=cjs", "--platform=node",
      "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const c = await import(`../${salida}?${Date.now()}`);
    if (c.quitarCiudad?.("bar la parada tudela", ["Tudela"]) !== "bar la parada") fallos.push("la ciudad pegada al nombre no se quita");
    if (c.quitarCiudad?.("Randstad", ["Tudela"]) !== "Randstad") fallos.push("quitarCiudad estropea un nombre sin ciudad");
    if (!c.coincideFuerte?.("Zara", "ZARA Gran Vía") || c.coincideFuerte?.("Rasta", "Oficial Rastas Madrid")) fallos.push("la coincidencia por palabras falla");
    if (!(c.similitud?.("Rasta", "Randstad Tudela") >= 0.5) || c.similitud?.("Rasta", "Mercadona") >= 0.5) fallos.push("el parecido entre nombres falla");
    const t = c.terminosDeOfertas?.("", ["administrativo sanitario", "enfermero"]) || [];
    if (t.some((x) => x.startsWith("administrati")) || !t.some((x) => x.startsWith("enferm"))) fallos.push(`palabras de ofertas genéricas: ${t.join(",")}`);
    const tras = [{ role: "gusi", text: "📸 He leído **Consorcio EDER**, pero no encuentro ningún sitio con ese nombre." }];
    const b1 = c.nombreDeLaFotoAnterior?.("búscalo", tras);
    const b2 = c.nombreDeLaFotoAnterior?.("búscalo en pamplona", tras);
    if (b1?.nombre !== "Consorcio EDER" || b1?.ciudad !== null || b2?.ciudad !== "Pamplona") fallos.push("'búscalo' después de una foto no se entiende");
    if (c.nombreDeLaFotoAnterior?.("búscalo", [{ role: "gusi", text: "📸 En la foto hay **botella de agua**." }])) fallos.push("'búscalo' tras un objeto busca el objeto como negocio");
    const p = c.PROMPT_VISION || "";
    if (!["escrito a mano", "NO adivines marcas", "\"busquedas_empresas\"", "\"nombre_corregido\"", "\"palabras_ofertas\""].every((x) => p.includes(x))) fallos.push("faltan reglas en las instrucciones de la foto");
  } catch (e) {
    fallos.push(`no se pudo probar: ${e.message?.slice(0, 80)}`);
  } finally {
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
  const lib = leerFuente("lib/camara/analizar-foto.ts");
  const ruta = leerFuente("app/api/gusi/analyze-image/route.ts");
  const chat = leerFuente("app/api/gusi/chat/route.ts");
  if (!ruta.includes("responderFoto(foto, { lat, lng, ciudadUsuario: await ciudadEnCamino })") ||!ruta.includes("form_data->>'ciudad'")) fallos.push("la ruta no usa el módulo o no mira la ciudad del CV");
  if (!chat.includes("nombreDeLaFotoAnterior(message, history)")) fallos.push("el chat no entiende 'búscalo' tras una foto");
  // Los datos de una tarjeta nunca en la ficha de otra empresa, ninguna web de
  // Google se toma por la de la empresa, y "en la calle" es en la calle.
  if (!lib.includes('if (deLaFoto.email && encontrado && encontrado.via !== "exacto") encontrado = null;')) fallos.push("el correo de una tarjeta puede acabar en otra empresa");
  if (!lib.includes("PLATAFORMAS.test(dominioDe(web))") || !lib.includes("website: webPropia(r.website)")) fallos.push("se deducen correos de webs de Google o Facebook");
  if (!lib.includes("distanciaKm({ lat, lng }, r.geometry.location) <= 1")) fallos.push("'en la calle' no comprueba la distancia");
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});
// Las empresas veían siempre 0 candidatos (17 oct 2026): el portal miraba la
// visibilidad en una columna de Supabase que no existe, mientras 16 personas la
// tenían activada en user_cvs. Y el CV completo (/talento) leía una tabla vacía.
test("las empresas ven a los candidatos visibles y solo ellas saben quién es cada uno", () => {
  const api = leerFuente("app/api/empresas/candidatos/route.ts");
  const talento = leerFuente("app/talento/[id]/page.tsx");
  // 21 nov 2026: la consulta de los visibles pasó a lib/empresas/candidatos.ts (la usan la lista, /talento y las invitaciones).
  const lib = leerFuente("lib/empresas/candidatos.ts");
  const checks = {
    "el portal lee la visibilidad de user_cvs": lib.includes("uc.visible_empresas = true") && api.includes("candidatosVisibles(") && !api.includes('.from("profiles")'),
    // 17 dic 2026: quien no es empresa verificada ya no ve fichas reales sin nombre, sino ejemplos inventados.
    "quien no es empresa solo recibe fichas de ejemplo, sin consultar candidatos reales":
      /if \(!cuenta\) \{[^}]{0,400}candidatos: EJEMPLOS/.test(api) && api.indexOf("candidatos: EJEMPLOS") < api.indexOf("candidatosVisibles("),
    "buscar por correo o teléfono no delata a nadie": lib.includes("(uc.form_data - 'email' - 'telefono'"),
    "el CV completo sale de user_cvs": talento.includes("candidatoVisible(id)") && lib.includes("FROM user_cvs") && !talento.includes('.from("cvs")'),
    // Desde el 4 nov 2026 el Plan Empresa se mira con cuentaEmpresa (el propio
    // o el de la empresa que le ha dado acceso), no con el plan de quien mira.
    "el CV completo solo lo ven las empresas y el propio candidato": talento.includes("await cuentaEmpresa(quien)")
      && talento.includes("if (!esElMismo && !cuenta)") && talento.includes("quien.id === id"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});
// EMPRESAS VERIFICADAS (21 nov 2026, decisiones de Michel). Pagar el Plan
// Empresa ya no da los candidatos: solo empresas, ETT y agencias que Michel
// verifica, con un código al correo de la empresa. Cada empresa ve su sector;
// ETT y agencias, todos. Se ordenan por una puntuación de hechos comprobables
// (sin IA, sin foto, edad ni origen) y las preguntas discriminatorias no se guardan.
test("empresas: NIF, alcance por sector, puntuación por hechos y preguntas prohibidas", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-empresas-entrada.ts";
  const salida = ".sello-empresas.cjs";
  const fallos = [];
  try {
    writeFileSync(entrada, 'export * from "./lib/empresas/reglas";\nexport { PLANTILLAS } from "./lib/empresas/plantillas-entrevista";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node",
      "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}?${Date.now()}`);
    // NIF: sociedades, autónomos con DNI y NIE; el dígito o la letra de control importan.
    for (const [nif, ok] of [["B12345674", true], ["B12345675", false], ["b-1234567-4", true], ["12345678Z", true], ["12345678A", false],
      ["X1234567L", true], ["P1234567D", true], ["P12345674", false], ["Q1234567X", false], ["", false]]) {
      if (m.nifValido(nif) !== ok) fallos.push(`NIF ${nif || "(vacío)"} ${ok ? "rechazado" : "aceptado"}`);
    }
    for (const [tipo, n, ok] of [["ett", "12345678", true], ["ett", "31/0012/95", true], ["ett", "123", false], ["agencia", "9900000123", true], ["agencia", "abc", false]]) {
      if (m.autorizacionValida(tipo, n) !== ok) fallos.push(`autorización ${tipo} ${n}`);
    }
    // Alcance: el sector sale de los puestos del CV.
    const s = m.sectoresDelCv({ subtitulo: "Camarero", experiencia: [{ puesto: "Mozo de almacén" }] });
    if (!s.includes("hosteleria") || !s.includes("almacen")) fallos.push(`sectores del CV: ${s}`);
    if (m.sectoresDelCv({}).join() !== "general") fallos.push("un CV sin puestos no es «general»");
    const bar = { tipo: "empresa", sectores: ["hosteleria"] };
    if (m.puedeVer(bar, ["almacen"])) fallos.push("un bar ve a un mozo de almacén");
    if (!m.puedeVer(bar, ["almacen", "hosteleria"])) fallos.push("un bar no ve a un camarero que también fue mozo");
    if (!m.puedeVer({ tipo: "ett", sectores: [] }, ["salud"]) || !m.puedeVer({ tipo: "agencia", sectores: [] }, ["general"])) fallos.push("una ETT o agencia no ve todos los sectores");
    if (m.puedeVer(bar, ["general"]) || !m.puedeVer({ tipo: "empresa", sectores: ["otro"] }, ["general"])) fallos.push("«general» no va con «otro sector»");
    // Puntuación: hechos comprobables; la carta de recomendación pesa más que la de presentación.
    const hoy = new Date("2026-11-21T10:00:00Z");
    const completo = { subtitulo: "Camarera", email: "a@b.es", telefono: "600000000", aptitudes: ["Barra", "Caja", "Cafetera"],
      idiomas: [{ nombre: "Español", nivel: 5 }], formacion: [{ titulo: "Manipulador de alimentos", centro: "X" }],
      experiencia: [{ puesto: "Camarera", empresa: "Bar", fechas: "2022 - 2025" }] };
    const p = (cv, referencias, cartasPresentacion, actualizado) => m.puntuacionCandidato({ cv, referencias, cartasPresentacion, actualizado, ahora: hoy }).total;
    if (p(completo, 2, 0, "2026-11-20") !== 100) fallos.push(`CV completo con 2 cartas: ${p(completo, 2, 0, "2026-11-20")}`);
    if (p({}, 0, 0, null) !== 0) fallos.push(`perfil vacío: ${p({}, 0, 0, null)}`);
    if (!(p(completo, 1, 0, "2026-11-20") > p(completo, 0, 1, "2026-11-20"))) fallos.push("la carta de recomendación no pesa más que la de presentación");
    if (p(completo, 1, 1, "2026-11-20") !== p(completo, 2, 0, "2026-11-20")) fallos.push("una de recomendación + una de presentación no llenan las cartas");
    if (p(completo, 0, 0, "2025-01-01") >= p(completo, 0, 0, "2026-11-20")) fallos.push("un CV viejo puntúa igual que uno al día");
    const conDatosPersonales = { ...completo, fotoUrl: "https://x/foto.jpg", fechaNacimiento: "1990-01-01", nacionalidad: "Colombia", sexo: "mujer" };
    if (p(conDatosPersonales, 1, 0, "2026-11-20") !== p(completo, 1, 0, "2026-11-20")) fallos.push("la foto, la edad o el origen cambian la puntuación");
    const r = m.puntuacionCandidato({ cv: {}, referencias: 0, cartasPresentacion: 0, actualizado: null, ahora: hoy });
    if (r.partes.reduce((a, x) => a + x.max, 0) !== 100 || r.partes.some((x) => !x.consejo)) fallos.push("las partes no suman 100 o falta un consejo");
    // Preguntas que no se pueden hacer; las del puesto, sí.
    for (const q of ["¿Tienes hijos?", "¿Qué edad tienes?", "¿De dónde eres?", "¿Estás casada?", "¿Piensas quedarte embarazada pronto?", "¿Estás afiliado a algún sindicato?"]) {
      if (!m.preguntaDiscriminatoria(q)) fallos.push(`deja pasar «${q}»`);
    }
    for (const q of ["¿Cómo atiendes a un cliente enfadado?", "¿Tienes permiso de trabajo en vigor?", "¿Tienes carné de conducir?", "¿Qué disponibilidad tienes los fines de semana?"]) {
      if (m.preguntaDiscriminatoria(q)) fallos.push(`frena «${q}»`);
    }
    // El aviso dice «trata del embarazo», no «trata de el embarazo» (visto en producción el 21 nov 2026).
    if (m.deTema("el embarazo o los hijos") !== "del embarazo o los hijos" || m.deTema("la edad") !== "de la edad") fallos.push("el aviso dice «de el»");
    // Plantillas: una por sector, dentro de los límites de una entrevista y sin nada prohibido.
    for (const { id } of m.SECTORES_EMPRESA) {
      const l = m.PLANTILLAS[id];
      if (!l || l.length < 3 || l.length > 8) { fallos.push(`plantilla de ${id}: ${l?.length ?? 0} preguntas`); continue; }
      for (const q of l) {
        if (q.texto.length > 300 || !q.puntos.length || q.puntos.length > 5 || q.puntos.some((x) => x.length > 160)) fallos.push(`plantilla de ${id} se pasa de largo: ${q.texto.slice(0, 40)}`);
        if ([q.texto, ...q.puntos].some((x) => m.preguntaDiscriminatoria(x))) fallos.push(`plantilla de ${id} con pregunta prohibida: ${q.texto.slice(0, 40)}`);
      }
    }
  } catch (e) {
    fallos.push(`no se pudo probar: ${e.message?.slice(0, 120)}`);
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});

test("solo las empresas verificadas ven candidatos, y cada una los de su alcance", () => {
  const cuenta = leerFuente("lib/empresas/cuenta.ts");
  const verif = leerFuente("lib/empresas/verificacion.ts");
  const api = leerFuente("app/api/empresas/candidatos/route.ts");
  const talento = leerFuente("app/talento/[id]/page.tsx");
  const invitar = leerFuente("app/api/empresas/entrevistas/invitar/route.ts");
  const entrevistas = leerFuente("lib/entrevistas/empresa.ts");
  const admin = leerFuente("app/api/admin/empresas/route.ts");
  const precios = leerFuente("app/precios/page.tsx");
  const privacidad = leerFuente("app/privacidad/page.tsx");
  const borrar = leerFuente("lib/cuenta/borrar-datos.ts");
  const checks = {
    // 17 dic 2026: hacen falta las dos cosas, la verificación y el Plan Empresa; pagar solo no abre nada.
    "pagar solo no abre candidatos: hace falta la empresa verificada": /const propia = await alcanceDe\(u\.id\);\s*if \(propia\) \{\s*if \(!\(await alCorriente\(/.test(cuenta)
      && /const suya = await alcanceDe\(m\.empresa_id\);\s*if \(!suya \|\| !\(await alCorriente\(m\.empresa_id/.test(cuenta)
      && (cuenta.match(/getUserPlan\(/g) || []).length === 1
      && /async function alCorriente[^{]*\{\s*if \(activadaEn && new Date\(activadaEn\) < COBRO_DESDE\) return true;\s*return \(await getUserPlan\(titularId\)[^;]*\) === "empresa";\s*\}/.test(cuenta),
    "solo cuenta una empresa activa (con el código metido)": /WHERE user_id = \$1 AND estado = 'activa'/.test(verif),
    "del código solo se guarda la huella, caduca y tiene intentos": verif.includes("codigo_hash") && !/\bcodigo\s+TEXT\b/.test(verif)
      && verif.includes("timingSafeEqual") && verif.includes("INTENTOS_CODIGO") && verif.includes("codigo_caduca < now()"),
    // 17 dic 2026: antes, sin secreto se firmaba con la palabra fija "empresa", que está en este repositorio público.
    "el código no se firma con una palabra fija": !/createHmac\("sha256", [^)]*\|\| *"/.test(verif) && verif.includes("if (!secreto) throw"),
    "un NIF, una sola cuenta verificada": verif.includes("ON empresa_verificacion (nif) WHERE estado IN ('aprobada', 'activa')"),
    "la lista aplica el alcance y la valoración es solo para empresas": api.includes("ordenarParaEmpresa(todos, cuenta.alcance)")
      && api.indexOf("if (!cuenta)") < api.indexOf("puntuacion: c.puntuacion.total"),
    "el CV completo mira el sector antes de gastar cupo": talento.includes("puedeVer(cuenta.alcance, ficha.sectores)")
      && talento.indexOf("puedeVer(cuenta.alcance") < talento.indexOf("abrirCandidato(cuenta.empresaId"),
    "solo se invita a quien se puede ver": invitar.includes("puedeVer(cuenta.alcance, ficha.sectores)"),
    "las preguntas discriminatorias no se guardan": entrevistas.includes("preguntaDiscriminatoria"),
    "aprobar es solo de ADMIN_EMAILS con el correo verificado, y el código no vuelve en la respuesta":
      !admin.includes("RESUMEN_DIARIO_EMAILS") && admin.includes("u?.confirmado") && !/NextResponse\.json\(\{[^}]*codigo/.test(admin),
    "el Plan Empresa vende candidatos solo con la empresa verificada": !precios.includes("Ver candidatos con nombre") && precios.includes("cuando verificamos tu empresa"),
    "la privacidad dice quién ve el CV y cómo se puntúa": privacidad.includes("Pagar un plan no da acceso a los candidatos") && privacidad.includes("No la calcula ninguna IA"),
    "borrar la cuenta borra el alta de la empresa": borrar.includes("empresa_verificacion"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// Guzzi con iniciativa (17 oct 2026): "¿qué curso me conviene?" se contesta
// con su CV, una plaza gratis, las ofertas que lo piden y negocios de la zona;
// y al enseñar ofertas avisa una vez del curso que le falta. Sin exagerar: el
// carné de carretillero no es obligatorio para todo mozo, y el manipulador de
// alimentos no convierte a una camarera en cocinera.
test("Guzzi recomienda el siguiente paso con datos y sin exagerar", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-siguiente-paso.cjs";
  const fallos = [];
  try {
    execFileSync("npx", ["esbuild", "lib/guzzi/siguiente-paso.ts", "--bundle", "--format=cjs", "--platform=node",
      "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}?${Date.now()}`);
    for (const t of ["¿Qué curso me conviene?", "¿Cómo consigo un trabajo mejor?", "¿qué me falta para trabajar de camarero?", "en qué me puedo formar"]) {
      if (!m.pideSiguientePaso?.(t)) fallos.push(`no entiende «${t}»`);
    }
    for (const t of ["curso de carretillero en Pamplona", "busco trabajo de camarero en Tudela", "¿qué me falta en mi CV?"]) {
      if (m.pideSiguientePaso?.(t)) fallos.push(`se lleva «${t}»`);
    }
    const mozo = { subtitulo: "Mozo de almacén", experiencia: [{ puesto: "Mozo de almacén", empresa: "X" }] };
    const pista = m.pistaDeCurso?.("mozo de almacén", mozo, []) || "";
    if (!pista.includes("**Carné de carretillero** (obligatorio por ley para esas tareas)")) fallos.push(`pista: ${pista.slice(0, 90)}`);
    if (m.pistaDeCurso?.("mozo de almacén", { ...mozo, aptitudes: "carnet de carretillero" }, [])) fallos.push("avisa de un curso que ya está en el CV");
    if (m.pistaDeCurso?.("mozo de almacén", mozo, [{ role: "gusi", text: pista }])) fallos.push("repite la pista en la misma conversación");
    if (m.pistaDeCurso?.("barista", null, [])) fallos.push("sin CV avisa de un curso que no es obligatorio");
    const carretillero = { nombre: "Carné de carretillero", puesto: "Mozo de almacén", puestosQueLoPiden: ["carretillero", "mozo de almacén", "preparador de pedidos"] };
    const manipulador = { nombre: "Manipulador de alimentos", puesto: "Camarera", puestosQueLoPiden: ["camarero", "cocinero", "reponedor"] };
    if (m.puestosQueAbre?.(carretillero, mozo).join() !== "carretillero") fallos.push("el carné no abre la puerta a carretillero");
    if (m.puestosQueAbre?.(manipulador, { subtitulo: "Camarera" }).length !== 0) fallos.push("dice que el manipulador convierte a una camarera en cocinera");
    if (m.cvConContenido?.({ nombre: "", experiencia: [{ puesto: "" }] }) !== null) fallos.push("un CV vacío cuenta como CV");
    if (m.provinciaPorCodigoPostal?.("Tudela 31500") !== "31") fallos.push("no saca la provincia del código postal");
  } catch (e) {
    fallos.push(`no se pudo probar: ${e.message?.slice(0, 80)}`);
  } finally {
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
  const chat = leerFuente("app/api/gusi/chat/route.ts");
  if (!chat.includes("pideSiguientePaso(message)") || (chat.match(/pistaDeCurso\(puestoBusqueda, cvObjeto, history\)/g) || []).length !== 2) {
    fallos.push("el chat no contesta el siguiente paso o no da la pista al enseñar ofertas");
  }
  // "Bilbao, Vizcaya": buscando solo "Bizkaia" no salía ninguna de sus ofertas.
  if (!leerFuente("lib/cursos/para-esa-persona.ts").includes('Bizkaia: ["Vizcaya"]')) fallos.push("las provincias no tienen sus otros nombres");
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});
// "Ofertas recomendadas para ti" eran las seis más nuevas de la ciudad, de
// cualquier cosa: a un carretillero de Tudela le salía "Profesor/a particular"
// (17 oct 2026). Ahora salen de los puestos de su CV, sin rellenar con nada.
test("las ofertas recomendadas salen del CV, no de lo último publicado", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-puestos-cv.cjs";
  const fallos = [];
  try {
    execFileSync("npx", ["esbuild", "lib/job-search/puestos-del-cv.ts", "--bundle", "--format=cjs", "--platform=node",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}?${Date.now()}`);
    const cv = { subtitulo: "Reponedor, Repartidor, Encargado de Almacén y Ventas", experiencia: [
      { puesto: "Ayudante de cocina y camarero", fechas: "2009" },
      { puesto: "Carretillero - mantenimiento de maquinaria", fechas: "2015-2026" }] };
    const p = m.patronesDelCv?.(cv) || [];
    if (!p.includes("carretill") || !p.includes("reponed") || !p.includes("almacen")) fallos.push(`puestos del CV: ${p.join(",")}`);
    if (p.indexOf("carretill") > p.indexOf("cocin") && p.includes("cocin")) fallos.push("la experiencia más antigua va antes que la reciente");
    for (const t of ["Profesor/a particular a domicilio", "Director/a de Delegación", "Terapeuta ocupacional"]) {
      if (m.patronDelTitulo?.(t, p) !== -1) fallos.push(`recomienda «${t}» a un carretillero`);
    }
    for (const t of ["Carretilleros/as", "Mozo/a almacén con carnet de carretilla", "Cajero/a Reponedor/a"]) {
      if (!(m.patronDelTitulo?.(t, p) >= 0)) fallos.push(`no recomienda «${t}»`);
    }
    if (m.raiz?.("cajero") !== "cajer" || m.raiz?.("pintor") !== "pintor") fallos.push("raíces demasiado cortas (caj, pint)");
    if ((m.patronesDelCv?.({ nombre: "Ana" }) || []).length !== 0) fallos.push("sin puestos en el CV recomienda algo");
    // A un camarero de bar le salían "Camarera/o de pisos" (limpieza de hotel).
    const camarero = { subtitulo: "Camarero", experiencia: [{ puesto: "Camarero" }] };
    if ((m.puestosDelCv?.(camarero) || []).length !== 1) fallos.push("el mismo puesto sale repetido");
    if (!/de\\s\+pisos/.test(m.exclusionesDelCv?.(camarero, m.patronesDelCv(camarero)) || "")) fallos.push("a un camarero de bar le recomienda camarera de pisos");
    if (m.exclusionesDelCv?.({ subtitulo: "Camarera de pisos" }, ["camar"]) !== null) fallos.push("a una camarera de pisos le quita lo suyo");
    if (m.palabraPrincipal?.("DEPENDIENTES/AS T. PARCIAL GIJON") !== "dependiente") fallos.push(`oficio del título: ${m.palabraPrincipal?.("DEPENDIENTES/AS T. PARCIAL GIJON")}`);
  } catch (e) {
    fallos.push(`no se pudo probar: ${e.message?.slice(0, 80)}`);
  } finally {
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
  const portada = leerFuente("app/api/dashboard/route.ts");
  const consulta = leerFuente("lib/job-search/ofertas-para-ti.ts");
  if (!portada.includes("ofertasParaTi(cvs[0]?.form_data ?? null, profile?.ciudad)") || /ORDER BY "createdAt" DESC\s+LIMIT \$2/.test(portada)) {
    fallos.push("la portada no usa el CV o sigue rellenando con lo último publicado");
  }
  if (!consulta.includes("WITH zona AS MATERIALIZED") || !consulta.includes("regexDePatrones(patrones)")) fallos.push("la consulta no filtra primero por zona");
  const guardados = leerFuente("app/app/guardados/Content.tsx");
  if (!guardados.includes("puestosDelCv(") || guardados.includes("if (ciudad || sector)")) fallos.push("Guardados recomienda por ciudad sin mirar el CV");
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});
// El plan Empresa se vendía con alertas de candidatos, API, exportar
// contactos, "soporte 24/7" y precios de InfoJobs sin fuente; y la oferta que
// mandaba una empresa iba a una tabla que no existe (17 oct 2026).
test("a las empresas se les vende lo que hay y su oferta se guarda", () => {
  const empresas = leerFuente("app/empresas/page.tsx").replace(/^\s*\/\/.*$/gm, "");
  const precios = leerFuente("app/precios/page.tsx").replace(/^\s*\/\/.*$/gm, "");
  const portada = leerFuente("app/(home)/page.tsx").replace(/^\s*\/\/.*$/gm, "");
  const ruta = leerFuente("app/api/empresas/publicar/route.ts");
  const checks = {
    "sin promesas que no existen en /empresas": !/369|Alertas de nuevos candidatos|API de acceso|24\/7|Exporta contactos|optimizado por IA|Guzzi la incluye/.test(empresas),
    "los testimonios solo si los hay": empresas.includes("{TESTIMONIOS.length > 0 && ("),
    // 17 dic 2026: ver candidatos va con el Plan Empresa y la empresa verificada (del 21 nov al 17 dic fue gratis para las verificadas).
    "precios no vende candidatos sin verificar, ni soporte 24/7": !precios.includes("Ver candidatos con nombre, email y teléfono")
      && precios.includes("cuando verificamos tu empresa") && !/candidatos gratis|Ver los perfiles es gratis|>0€<|num: "0€"/.test(empresas) && !/Soporte 24\/7/.test(precios + portada),
    "la oferta se guarda en nuestra base y avisa al equipo": ruta.includes("INSERT INTO oferta_empresa") && ruta.includes("sendOfertaEmpresaAvisoEmail(")
      && !ruta.includes('from("ofertas_empresas")'),
    "no promete publicarla en minutos": !leerFuente("app/empresas/publicar/page.tsx").includes("publicada en minutos"),
    "borrar la cuenta borra sus ofertas": leerFuente("lib/cuenta/borrar-datos.ts").includes('oferta_empresa: "user_id"'),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// GUZZI REDACTA LA OFERTA CON LA EMPRESA (piloto, 17 dic 2026). Va detrás de un
// interruptor, no guarda nada (la ficha vive en el navegador hasta que la empresa
// manda el formulario), al modelo no va ningún dato de candidatos y lo que
// discrimina (edad, sexo, aspecto…) no pasa a la ficha.
test("Guzzi redacta la oferta: piloto con interruptor, sin guardar nada y sin requisitos que discriminan", () => {
  const ruta = leerFuente("app/api/empresas/oferta-guzzi/route.ts");
  const ficha = leerFuente("lib/empresas/borrador-oferta.ts");
  const publicar = leerFuente("app/api/empresas/publicar/route.ts");
  const checks = {
    "sin GUZZI_EMPRESAS_MVP=1 no existe para nadie": ruta.includes('if (process.env.GUZZI_EMPRESAS_MVP !== "1") return false;')
      && /if \(!enPiloto\(u\)\) return NextResponse\.json\(\{ error: "No disponible" \}, \{ status: 404 \}\)/.test(ruta),
    "pide sesión, correo verificado y tiene tope": ruta.includes("await correoSinVerificar(req)") && ruta.includes("status: 401") && ruta.includes('checkUserRateLimit("oferta-guzzi"'),
    "no guarda nada ni toca candidatos": !/getPool|INSERT|UPDATE|candidatos/.test(ruta.replace(/^\s*(\/\/|\*).*$/gm, "")),
    "no se inventa: lo dicen las instrucciones y lo que falta queda sin indicar": ruta.includes("No inventes nada") && ruta.includes("No deduzcas el municipio de un código postal"),
    "la ficha quita lo que discrimina": /const tema = c === "tareas" \? null : noSePuedePedir\(x\);/.test(ficha) && /\["la edad",/.test(ficha) && /\["el sexo",/.test(ficha),
    "«mayor de edad» y «trabajos en altura» sí se pueden pedir": ficha.includes("mayor(es)? de edad") && !/\\baltura\\b\|/.test(ficha),
    "la oferta se manda una sola vez aunque se pulse dos": publicar.includes("pg_advisory_xact_lock(hashtext($1))") && publicar.includes("interval '10 minutes'")
      && publicar.indexOf("if (repetida)") < publicar.indexOf("sendOfertaEmpresaAvisoEmail("),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});
// CONTRASTE DEL INFORME DE CHATGPT + CABEZA DE GUZZI (17 dic 2026). Lo que se
// prometía y no pasaba (ver la carta en el plan gratis, sueldos de Adzuna sin
// sentido, «Mi plan» Empresa sin candidatos, el plan elegido que se perdía al
// registrarse) y lo que dice la voz grabada de Guzzi, que tiene que cuadrar
// con los límites de verdad: si cambian, el audio miente y hay que regrabarlo.
// GUZZI EMPRESAS POR VOZ (fase 0, 17 dic 2026). Apagado salvo dos interruptores y
// la clave propia; la clave no sale del servidor (el navegador recibe un pase de
// un uso con la configuración fijada); al modelo no le llega nada de candidatos;
// la herramienta usa la misma lógica que el redactor escrito (quita lo que
// discrimina) y la voz no pasa por nuestro servidor.
test("Guzzi por voz: apagado sin interruptores, sin la clave en el navegador y sin datos de candidatos", () => {
  const ruta = leerFuente("app/api/empresas/voz/sesion/route.ts");
  const voz = leerFuente("lib/empresas/voz.ts");
  const cliente = leerFuente("components/empresas/GuzziVoz.tsx");
  const sinComentarios = (s) => s.replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, "");
  const checks = {
    "sin GUZZI_EMPRESAS_MVP=1, GUZZI_EMPRESAS_VOZ=1 y la clave, no hay voz": ruta.includes('if (process.env.GUZZI_EMPRESAS_MVP !== "1" || process.env.GUZZI_EMPRESAS_VOZ !== "1" || !process.env.GEMINI_API_KEY_VOZ) return false;')
      && /if \(!vozActiva\(u\)\) return NextResponse\.json\(\{ error: "No disponible" \}, \{ status: 404 \}\)/.test(ruta),
    "el pase pide correo verificado, sesión y tiene tope": ruta.includes("await correoSinVerificar(req)") && ruta.includes("status: 401") && ruta.includes('checkUserRateLimit("voz-empresa"'),
    "el pase es de un uso y lleva la configuración fijada": ruta.includes("uses: 1") && ruta.includes("bidiGenerateContentSetup: configuracionVoz()"),
    "la clave solo en el servidor": !/GEMINI_API_KEY/.test(sinComentarios(cliente)) && !/process\.env/.test(sinComentarios(voz)) && !/NEXT_PUBLIC_GEMINI/.test(ruta + voz + cliente),
    // No lee datos: ni la base ni más llamadas que el pase. Lo único que va al modelo es la ficha.
    "al modelo no le llega nada de candidatos": !/getPool|user_cvs|supabase|fetch\(/i.test(sinComentarios(voz))
      && (cliente.match(/fetch\("([^"]+)"/g) || []).every((f) => f === 'fetch("/api/empresas/voz/sesion"') && !/getPool|user_cvs|supabase/i.test(sinComentarios(cliente)),
    "la herramienta usa la lógica del redactor (quita lo que discrimina)": voz.includes("aplicarCambios(actual, cambios)") && voz.includes("preguntasQueFaltan(borrador)"),
    "solo existe redactar_oferta": (voz.match(/name: "/g) || []).length === 1 && cliente.includes('if (fc.name !== "redactar_oferta")'),
    "la web deja conectar con la voz y con nada más nuevo": /connect-src [^;]*wss:\/\/generativelanguage\.googleapis\.com;/.test(leerFuente("next.config.ts")),
    "en pantalla dice que es una IA y que no se guarda el audio": cliente.includes("Estás hablando con Guzzi, un asistente con IA. No se guarda el audio"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});
test("Lo que se promete cuadra: carta del gratis, fichas, plan Empresa, plan elegido y voz de Guzzi", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync, existsSync } = await import("node:fs");
  const entrada = ".sello-promesas-entrada.ts", salida = ".sello-promesas.cjs";
  const fallos = [];
  try {
    writeFileSync(entrada, 'export * from "./lib/guzzi/respuestas-fijas";\nexport * from "./lib/ficha-oferta";\nexport { destinoSeguro, planDelDestino } from "./lib/auth/destino";\nexport { LIMITS, RESUMEN_PLAN_EMPRESA, VER_CANDIDATOS_EMPRESA } from "./lib/plan-limits";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--external:ioredis",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const g = await import(`../${salida}?${Date.now()}`);
    // 1. La carta: en el gratis no se ve antes de salir, y Guzzi no puede decir que sí.
    const conOfertas = [{ role: "gusi", text: "🔍 **2 ofertas**", jobs: [{ id: "db-1", titulo: "Soldador TIG", empresa: "Uno" }, { id: "db-2", titulo: "Soldador MIG", empresa: "Dos" }] }];
    const gratis = g.respuestaOfertasMostradas("a todas", conOfertas, true, false)?.reply || "";
    const pago = g.respuestaOfertasMostradas("a todas", conOfertas, true, true)?.reply || "";
    if (/la ves antes|veas lo que se manda/.test(gratis) || !/planes de pago/.test(gratis)) fallos.push("en el gratis Guzzi promete que la carta se ve antes de salir");
    if (!/la ves antes de que salga/.test(pago)) fallos.push("en los de pago Guzzi ya no dice que la carta se ve");
    const chat = leerFuente("app/api/gusi/chat/route.ts");
    if ((chat.match(/respuestaOfertasMostradas\([^)]*!esPlanGratis\)/g) || []).length < 2) fallos.push("el chat no le pasa a Guzzi si el plan ve la carta");
    const guia = leerFuente("lib/guias/contenido.ts");
    if (/la ves antes de que salga|revisas la carta antes/i.test(guia.match(/La carta, escrita para esa empresa[\s\S]{0,600}/)?.[0] || "x")) fallos.push("la guía promete ver la carta sin decir que es de pago");
    // 2. Fichas: sueldos de Adzuna imposibles y descripciones de otro puesto.
    for (const [s, f, esperado] of [["93600", "ADZUNA_ES", true], ["72000 - 100800", "ADZUNA_ES", true], ["138240", "ADZUNA_ES", true],
      ["10200", "ADZUNA_ES", false], ["93600", "JOOBLE", false], ["Ver en oferta", "ADZUNA_ES", false]]) {
      if (g.sueldoDudoso(s, f) !== esperado) fallos.push(`sueldoDudoso(${s}, ${f}) debería ser ${esperado}`);
    }
    const relleno = " Ofrecemos contrato estable, buen ambiente de trabajo y posibilidades reales de crecer dentro de la empresa.";
    if (!g.descripcionDeOtroPuesto("Camarero/a de sala", "Buscamos programador Java con experiencia en Spring y microservicios." + relleno + relleno)) fallos.push("no avisa de una descripción de otro puesto");
    if (g.descripcionDeOtroPuesto("Camarero/a de sala", "Buscamos camareros para nuestro restaurante, turno de tarde." + relleno + relleno)) fallos.push("avisa en una descripción que sí es del puesto");
    if (g.descripcionDeOtroPuesto("Camarero", "Corta.")) fallos.push("avisa en descripciones demasiado cortas para juzgar");
    for (const p of ["app/empleo/oferta/[id]/page.tsx", "app/app/ofertas/[id]/OfertaDetalleClient.tsx"]) {
      const t = leerFuente(p);
      if (!t.includes("TEXTO_SUELDO_DUDOSO") || !t.includes("{AVISO_DESCRIPCION}")) fallos.push(`${p} no usa los avisos de la ficha`);
    }
    // 3. El Plan Empresa dice lo mismo en todas partes, y habla de candidatos.
    if (!/candidatos/.test(g.RESUMEN_PLAN_EMPRESA) || !g.RESUMEN_PLAN_EMPRESA.startsWith(g.VER_CANDIDATOS_EMPRESA)) fallos.push("RESUMEN_PLAN_EMPRESA no habla de candidatos");
    const perfil = leerFuente("app/app/perfil/page.tsx");
    if ((perfil.match(/RESUMEN_PLAN_EMPRESA/g) || []).length < 3 || /desc: "200 CVs/.test(perfil)) fallos.push("«Mi plan» no usa la frase común del Plan Empresa");
    if (!/\[VER_CANDIDATOS_EMPRESA,/.test(leerFuente("app/app/pago-exitoso/page.tsx"))) fallos.push("el pago correcto del Plan Empresa no dice lo de los candidatos");
    // 4. El plan elegido sobrevive al registro, y el destino no abre la puerta a otra web.
    if (g.destinoSeguro("/precios?plan=esencial") !== "/precios?plan=esencial" || g.planDelDestino("/precios?plan=esencial") !== "esencial") fallos.push("se pierde el plan elegido al registrarse");
    for (const malo of ["//malo.example.com", "/\\malo.example.com", "https://malo.example.com", "/precios\n//x", "/auth/login"]) {
      if (g.destinoSeguro(malo) !== null) fallos.push(`destinoSeguro deja pasar ${JSON.stringify(malo)}`);
    }
    if (g.planDelDestino("/precios?plan=gratis&x=1") !== null) fallos.push("planDelDestino acepta un plan que no existe");
    // 5. Ventajas al llegar al tope y voz grabada: los números son los de LIMITS, y en iPhone sin precio.
    const F = g.LIMITS.free, E = g.LIMITS.esencial;
    const voz = JSON.parse(leerFuente("lib/guzzi/voz-grabada.json") || "{}");
    const numeros = { tres: 3, quince: 15 };
    if (F.enviosCVDia !== numeros.tres || E.enviosCVDia !== numeros.quince || E.guzziMaxConsultasDia !== 2 * F.guzziMaxConsultasDia || E.entrevistasSemana !== null)
      fallos.push("los límites cambiaron: la voz grabada de «ventajas» dice 15 envíos en vez de 3, el doble de Guzzi y entrevistas sin límite. Regrabarla");
    if (!/diez céntimos/.test(voz.ventajas || "")) fallos.push("la voz de ventajas no dice «por unos diez céntimos al día»");
    if (/€|euro|céntimo|precio|2,99/i.test(voz["ventajas-ios"] || "x")) fallos.push("la voz de iPhone habla de precio");
    for (const id of Object.keys(voz)) if (!existsSync(`public/voz/guzzi/${id}.mp3`)) fallos.push(`falta public/voz/guzzi/${id}.mp3`);
    for (const f of ["idle.mp4", "working.mp4", "making.mp4", "celebrating.mp4", "waking.mp4", "guzzi.webp"]) if (!existsSync(`public/guzzi/${f}`)) fallos.push(`falta public/guzzi/${f}`);
    const ventajas = leerFuente("components/guzzi/VentajasEsencial.tsx");
    // 18 dic 2026: el botón es «Probar Esencial 7 días gratis» en los dos (sin precio)
    // y la letra pequeña del iPhone habla de la prueba de Apple, nunca de euros.
    const letraIos = (ventajas.match(/\{ios\s*\?\s*`([^`]*)`/) || [])[1];
    if (!ventajas.includes('`Probar Esencial ${DIAS_PRUEBA} días gratis`') || !letraIos || /€|euro|2,99|Stripe/i.test(letraIos) || !ventajas.includes('router.push("/app/perfil?tab=plan")'))
      fallos.push("la tarjeta de ventajas enseña precio o pago con Stripe en iPhone");
    if (!/ventajas: "guzzi"/.test(leerFuente("lib/guzzi-limits.ts")) || !/action: "ventajas_esencial:envios"/.test(chat)) fallos.push("al llegar al tope del gratis no salen las ventajas de Esencial");
  } catch (e) {
    fallos.push(`no se pudo probar: ${e.message?.slice(0, 80)}`);
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch {} }
  }
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});
// Del 12 al 17 oct 2026 la sugerencia de curso se repetía cada 3 horas a las
// mismas personas (42 veces): una fila de user_cvs con user_id "test" hacía
// fallar la lectura de lo ya sugerido y el error se tomaba por "nada".
test("la sugerencia de curso no se repite si no se puede leer lo ya enviado", () => {
  const r = leerFuente("app/api/cursos/sugerencias-cv/route.ts");
  return r.includes("const cvsValidos = cvs.filter((c) => UUID.test(c.user_id));")
    && /if \(errPrevias \|\| !data\) \{[\s\S]{0,300}?status: 500/.test(r)
    && !r.includes("for (const n of previas || [])");
});
// Desde el 3 dic 2026 la lectura de lo ya sugerido daba "fetch failed" cada 3
// horas: los ids de más de mil personas iban en la URL de Supabase y no cabían
// (con 400 ya falla). Se leen de 100 en 100.
// 8 dic 2026: las instrucciones de Guzzi decían que el paro baja al 50 % tras
// 180 días. El art. 270.2 de la LGSS vigente (BOE, consolidado del 25/11/2026)
// dice 70 % los primeros 180 días y 60 % desde el día 181.
test("Guzzi da el porcentaje del paro vigente (70 % y luego 60 %)", () => {
  const p = leerFuente("lib/guzzi/prompts.ts");
  return p.includes("el 70 % de la base reguladora los primeros 180 días y el 60 % desde el día 181")
    && !p.includes("y el 50 % después");
});
// 10 dic 2026: con 1.157 cuentas, listUsers({ perPage: 1000 }) sin recorrer
// páginas dejaba fuera la cuenta del centinela (que se saltó el recorrido de
// usuario entero) y a las 157 cuentas más antiguas en la retención.
test("nadie lee solo la primera página de cuentas de Supabase", () => {
  const sitios = ["lib/centinela/recorrido.ts", "app/api/auth/bienvenidas-pendientes/route.ts", "app/api/email/retention/route.ts"];
  const ayuda = leerFuente("lib/auth/todos-los-usuarios.ts");
  return ayuda.includes("for (let page = 1;") && ayuda.includes("if (data.users.length < 1000) break;")
    && sitios.every((s) => { const r = leerFuente(s); return r.includes("todosLosUsuarios(") && !/listUsers\(\{\s*perPage/.test(r); });
});
// 10 dic 2026: DevITjobs fecha «09.12.2026» y se leía como 12 de septiembre:
// desde el 1 dic sus ofertas nuevas salían viejas y el centinela la daba por callada.
test("las fechas día.mes.año de DevITjobs se leen bien y se corrigen al refrescar", () => {
  const r = leerFuente("lib/job-search/free-global-apis.ts");
  return r.includes("const europea = /^\\s*(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4})\\s*$/.exec(valor);")
    && r.includes("Number(europea[2]) - 1, Number(europea[1])")
    && r.includes(`"createdAt" = CASE WHEN "JobListing"."sourceName" = 'DEVITJOBS' THEN EXCLUDED."createdAt"`);
});
// 10 dic 2026: apps.lanbide.euskadi.net dejó de contestar el 3 dic y Lanbide se quedó sin plazas ni ofertas
test("Lanbide se lee del dominio que contesta (web.lanbide.eus)", () => {
  const plazas = leerFuente("lib/cursos/plazas/fuentes.ts");
  const ofertas = leerFuente("lib/job-search/ofertas-publicas.ts");
  return plazas.includes('url: "https://web.lanbide.eus/apps/FR_CURSOS_ODE_JSON?jsonCallBack=nombre"')
    && ofertas.includes('url: "https://web.lanbide.eus/apps/OF_OFERTAS_ODE_JSON"')
    && !/url: "https:\/\/apps\.lanbide\.euskadi\.net/.test(plazas + ofertas);
});
test("la sugerencia de curso lee lo ya enviado de 100 en 100", () => {
  const r = leerFuente("app/api/cursos/sugerencias-cv/route.ts");
  return r.includes("ids.slice(i * 100, (i + 1) * 100)")
    && !r.includes('.in("user_id", ids)') && !r.includes('.in("id", ids)');
});
// "Recomendar ofertas siempre está bien, pero por el currículum, no al
// tuntún" (Michel, 17 oct 2026): el buscador enseña ofertas según el CV antes
// de buscar, y sin CV se pide rellenarlo en vez de enseñar cualquier cosa.
test("el buscador recomienda ofertas según el CV y sin CV pide rellenarlo", () => {
  const ruta = leerFuente("app/api/ofertas/para-ti/route.ts");
  const buscar = leerFuente("app/app/buscar/page.tsx");
  const portada = leerFuente("app/api/dashboard/route.ts") + leerFuente("app/app/bienvenida/BienvenidaClient.tsx");
  return ruta.includes('if (!patronesDelCv(cv).length) return NextResponse.json({ estado: "sin-cv"') && ruta.includes("ofertasParaTi(cv, perfil?.ciudad, 6)")
    && buscar.includes('fetch("/api/ofertas/para-ti"') && buscar.includes('paraTi?.estado === "sin-cv"') && buscar.includes("Ofertas según tu CV")
    && portada.includes("estadoRecomendadas") && portada.includes('estadoRecomendadas === "sin-cv"');
});
// MUCHAS VISITAS, POCOS REGISTROS (18 oct 2026): de Google llegan unas 80
// personas al día, casi todas a una ficha de oferta, y se registraban 2 o 3.
// La ficha mandaba al registro sin la oferta, "Buscar similares" pedía entrar,
// y /empleo/[puesto]/[ciudad] decía "0 ofertas" (también camarero en Madrid).
test("de la ficha de oferta al registro y de vuelta a la oferta, sin perderla", () => {
  const ficha = leerFuente("app/empleo/oferta/[id]/page.tsx");
  const landing = leerFuente("app/empleo/[puesto]/[ciudad]/page.tsx");
  const registro = leerFuente("app/auth/registro/page.tsx");
  const checks = {
    "la ficha manda al registro con la oferta": ficha.includes("/auth/registro?oferta=${encodeURIComponent(row.id)}") && ficha.includes("Envía tu CV a {empresa ??"),
    "la ficha enseña más ofertas de lo mismo en su ciudad": ficha.includes("ofertasParecidas(") && !ficha.includes("Buscar similares en BuscayCurra"),
    "la ficha no enseña 'Ver en oferta' como sueldo": ficha.includes("sueldoDe(row.salary)"),
    "las páginas de puesto y ciudad no se generan al compilar ni buscan en la descripción":
      !landing.includes("generateStaticParams") && !landing.includes("description ILIKE") && landing.includes("ofertasParecidas("),
    // 30 nov 2026: la ciudad sin tildes está en la tabla de cada noche (una fila por ciudad).
    "la ciudad se busca sin tildes y en la tabla por ciudad": leerFuente("scripts/vps/ofertas-por-ciudad.sql").includes("SELECT translate(city, 'áéíóúñüÁÉÍÓÚÑÜàèìòùÀÈÌÒÙ', 'aeiounuAEIOUNUaeiouAEIOU') AS ciudad")
      && leerFuente("lib/job-search/ofertas-parecidas.ts").includes("WHERE o.ciudad ILIKE $1 AND u.title ~* $2")
      && leerFuente("lib/job-search/ofertas-parecidas.ts").includes("FROM ofertas_por_ciudad WHERE ciudad ILIKE $1"),
    "el registro guarda a qué oferta volver": registro.includes("destinoCuenta = ofertaId ? `/app/ofertas/${ofertaId}`") && registro.includes("/api/ofertas/resumen?id="),
    // Los botones de las páginas públicas que llevan dentro de la app dejaban a
    // la gente nueva en "Bienvenido de vuelta" (el login).
    "sin cuenta en el dispositivo, al registro con el destino": leerFuente("middleware.ts").includes("if (!request.cookies.get(COOKIE_CUENTA))")
      && leerFuente("middleware.ts").includes('registroUrl.searchParams.set("destino", destino)'),
    "el login ofrece crear cuenta a quien viene de un botón": leerFuente("app/auth/login/page.tsx").includes("¿Primera vez en BuscayCurra?"),
    // 17 dic 2026: también los cursos y Planes con el plan elegido; la regla es la
    // misma (solo rutas nuestras, sin «//» ni «\»). Lo prueba de verdad, con
    // direcciones malas, «Lo que se promete cuadra…».
    "el destino solo puede ser nuestro": /const nuestra = v\.startsWith\("\/app\/"\) \|\| v\.startsWith\("\/cursos\/"\) \|\| v === "\/precios" \|\| v\.startsWith\("\/precios\?"\);/.test(leerFuente("lib/auth/destino.ts"))
      && /if \(!nuestra \|\| v\.includes\("\/\/"\) \|\| v\.includes\("\\\\"\)/.test(leerFuente("lib/auth/destino.ts")),
    "al confirmar el correo se vuelve a la oferta": leerFuente("app/auth/callback/page.tsx").includes("sesion?.user?.user_metadata?.destino"),
    "al entrar sin redirect se vuelve a la oferta": leerFuente("app/auth/login/page.tsx").includes("entrada.user?.user_metadata?.destino"),
    "con sesión, el registro de una oferta lleva a la oferta": leerFuente("middleware.ts").includes("NextResponse.redirect(new URL(`/app/ofertas/${oferta}`"),
    "hacer el CV no pierde la oferta": leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx").includes("/app/curriculum?volver=") && leerFuente("app/app/curriculum/Content.tsx").includes("Volver a la oferta"),
    "banner de la App Store en Safari": leerFuente("app/layout.tsx").includes('itunes: { appId: "6775232067" }'),
    // 13 nov 2026: ya no hay "Ver la oferta original en Adzuna" (quien llega de
    // Google se iba a otro portal) ni se nombra el agregador.
    "no manda a la oferta original ni nombra al agregador": (ficha.match(/href=\{row\.sourceUrl\}/g) || []).length === 1 && ficha.includes("{oficial && row.sourceUrl && !caducada ? (") && !ficha.includes("nombreFuente(") && !/Ver la oferta original\{/.test(ficha),
    // Uno de cada cuatro no confirmaba el correo: botón a su bandeja.
    "botón para abrir el correo y confirmar": registro.includes("bandejaDe(email)") && registro.includes("mail.google.com"),
    // Abría la primera cuenta del móvil y no buscaba en spam.
    "Gmail se abre en la cuenta registrada y busca también en spam": registro.includes("authuser=${encodeURIComponent(email.trim())}") && registro.includes("in%3Aanywhere"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});
// /empresas enseñaba la página de enviar CV en producción: compilando en una
// carpeta llamada /app, Next.js confundía app/empresas con app/app/empresas
// (comprobado el 17 oct 2026 con dos compilaciones iguales salvo la carpeta).
test("la compilación no se hace en /app (confunde /empresas con /app/empresas)", () => {
  const d = leerFuente("Dockerfile");
  const builder = d.slice(d.indexOf("AS builder"), d.indexOf("AS runner"));
  return /^WORKDIR \/srv\/web$/m.test(builder) && !/^WORKDIR \/app$/m.test(builder) && !d.includes("--from=builder /app/");
});
// El 17 oct 2026 el servidor estuvo 29 minutos apagado y se veía el error del
// navegador o de la app. Ahora sale nuestra página de mantenimiento.
test("si el servidor no contesta sale nuestra página de mantenimiento", () => {
  const sw = leerFuente("public/sw.js");
  const pagina = leerFuente("public/mantenimiento.html");
  return sw.includes("event.request.mode !== 'navigate'") && sw.includes("c.add(new Request(PAGINA_MANTENIMIENTO")
    && /r\.status >= 502 && r\.status <= 504/.test(sw) && sw.includes(".catch(() => mantenimiento()")
    && pagina.includes("Volvemos en unos minutos") && !/<link[^>]+href="https?:|<script[^>]+src=/.test(pagina)
    && leerFuente("capacitor.config.ts").includes('errorPath: "mantenimiento.html"');
});
// La foto es un extra (17 oct 2026): cada una cuesta ~1 céntimo de GPT-4o y
// hasta 10-12 de Google Maps, y escribir el nombre del negocio es gratis.
test("la cámara se cuenta por mes: 5, 30, 100 y 300 fotos", () => {
  const limites = leerFuente("lib/plan-limits.ts");
  const ruta = leerFuente("app/api/gusi/analyze-image/route.ts");
  const textos = leerFuente("app/precios/page.tsx") + leerFuente("app/(home)/page.tsx");
  // En el orden del fichero: free, basico, esencial, pro, empresa.
  const fotos = [...limites.matchAll(/camaraMaxUsos: (\d+)/g)].map((m) => m[1]).join(",");
  const checks = {
    [`límites 5/30/30/100/300 (hay ${fotos})`]: fotos === "5,30,30,100,300",
    "el contador va por mes": ruta.includes("const dateKey = `camara-${new Date().toISOString().slice(0, 7)}`;"),
    "sin fotos se le dice que escriba el nombre del negocio": ruta.includes("escríbeme el nombre del negocio"),
    "ninguna página promete fotos al día ni ilimitadas": !/cámara al día|\/día por cámara|cámara ilimitada/i.test(textos),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});
test("Guzzi entiende los atajos, 'a todas' y los puestos que no lo son", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-guzzi-entrada.ts", salida = ".sello-guzzi.cjs";
  try {
    writeFileSync(entrada, 'export * from "./lib/guzzi/intents";\nexport * from "./lib/guzzi/entender";\nexport * from "./lib/guzzi/respuestas-fijas";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--external:ioredis",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const g = await import(`../${salida}?${Date.now()}`);
    const fallos = [];
    // Los atajos del chat (son textos nuestros, de components/GusiChat.tsx).
    for (const [f, esperado] of [
      ["Quiero enviar mi CV automáticamente a empresas", "envio_auto_info"],
      ["Quiero preparar una entrevista de trabajo", "entrevista_prep"],
      ["¿Cómo mejoro mi foto de CV? Dame prompts para ChatGPT", "foto_prompts"],
      ["busco trabajo de camarero en Tudela", "buscar"],
    ]) {
      const r = g.detectIntent(f, []);
      if (r !== esperado) fallos.push(`"${f.slice(0, 40)}" da ${r} (esperado ${esperado})`);
    }
    // "A todas", "la segunda"... solo si antes se le enseñaron ofertas.
    const conOfertas = [{ role: "user", text: "soldador en zaragoza" }, { role: "gusi", text: "🔍 **2 ofertas** de **soldador**:\n\n🥇 ...",
      jobs: [{ id: "db-1", titulo: "Soldador TIG", empresa: "Talleres Uno" }, { id: "db-2", titulo: "Soldador MIG", empresa: "Metal Dos" }] }];
    const sinOfertas = [{ role: "gusi", text: "¡Hola! Tengo millones de ofertas para ti." }];
    const refiere = g.refiereAOfertasMostradas;
    if (!refiere?.("me encantan todas, quiero mandar el curriculum a todas ellas", conOfertas)) fallos.push("'a todas' con ofertas no se reconoce");
    if (refiere?.("me encantan todas, quiero mandar el curriculum a todas ellas", sinOfertas)) fallos.push("'a todas' sin ofertas se toma por ofertas");
    if (refiere?.("vale, gracias", conOfertas)) fallos.push("'vale, gracias' se toma por mandar el CV");
    const segunda = g.respuestaOfertasMostradas?.("mándalo a la segunda", conOfertas, true);
    if (segunda?.jobs?.length !== 1 || segunda.jobs[0].id !== "db-2") fallos.push("'la segunda' no devuelve la segunda oferta");
    const todas = g.respuestaOfertasMostradas?.("a todas", conOfertas, true);
    if (todas?.jobs?.length !== 2 || /he enviado|enviados/i.test(todas.reply)) fallos.push("'a todas' no devuelve las ofertas o dice que ya las ha enviado");
    if (g.respuestaOfertasMostradas?.("a todas", conOfertas, false)?.jobs) fallos.push("sin CV no pide subirlo primero");
    // Puestos que no lo son → al modelo; puestos de verdad → no.
    if (!g.hayQueEntender?.("buscar", "Hola, soy un chaval de Murcia y estoy buscando curro en Italia de fontanero")) fallos.push("un puesto-frase no va al modelo");
    if (g.hayQueEntender?.("buscar", "camarero en Madrid")) fallos.push("'camarero en Madrid' va al modelo sin necesidad");
    if (g.hayQueEntender?.("chat", "gracias")) fallos.push("un 'gracias' va al modelo");
    const e = g.parseEntendido?.('Aquí va: {"accion":"buscar_ofertas","puesto":"camarero","lugar":"Londres","pais":"gb"}');
    if (e?.pais !== "uk" || e?.puesto !== "camarero") fallos.push(`la respuesta del modelo no se lee bien: ${JSON.stringify(e)}`);
    if (g.parseEntendido?.('{"accion":"borrar_todo"}') !== null) fallos.push("acepta una acción que no existe");
    // El modelo gratuito a veces contesta con voseo aunque se le pida "tú".
    const tuteo = g.sinVoseo?.("¿Y vos? Si tenés dudas, decime y te busco algo para vos.");
    if (tuteo !== "¿Y tú? Si tienes dudas, dime y te busco algo para ti.") fallos.push(`el voseo no se corrige: ${tuteo}`);
    if (g.sinVoseo?.("Tienes razón, puedes mirar las ofertas.") !== "Tienes razón, puedes mirar las ofertas.") fallos.push("sinVoseo cambia el tuteo normal");
    fallos.forEach((f) => console.log(`     ↳ ${f}`));
    const chat = leerFuente("app/api/gusi/chat/route.ts");
    const BS = String.fromCharCode(92);
    const ruta = chat.includes("refiereAOfertasMostradas(message, history)") && chat.includes("const puestoDelCV")
      && chat.includes('preIntent === "envio_auto_info"') && chat.includes("TEXTO_INFO_AU_PAIR") && chat.includes("sinVoseo(rawReply")
      && !chat.includes("de" + BS + BS + "s+limpieza") && chat.includes("🏢 **${sectorRaw}** en **${cityFromSector}**");
    if (!ruta) console.log("     ↳ el chat no usa lo nuevo (ofertas enseñadas, prefijo del CV, atajos o la expresión de sectores)");
    return fallos.length === 0 && ruta;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});
// Auditoria del 3 oct 2026, cuenta y funciones:
// - un suscriptor que pulsaba otro plan acababa en el 409 del checkout;
// - Mi Plan y "pago completado" vendian buscador avanzado, estadisticas y API;
// - el simulador decia "No se pudo analizar" a quien no pagaba;
// - los referidos prometian +10 CVs que nada aplicaba y se quedaban vacios;
// - las alertas mandaban hasta 12 correos al dia, "semanal" se ignoraba y no
//   habia pantalla para verlas ni quitarlas.
test("cambiar de plan no acaba en error ni se venden ventajas que no existen", () => {
  const p = leerFuente("app/app/perfil/page.tsx");
  const ok = leerFuente("app/app/pago-exitoso/page.tsx");
  return p.includes('if (planActual !== "free") return void irAPortal();') && !/Buscador avanzado|Estadísticas|IA avanzada|· API ·/.test(p + ok)
    && !ok.includes("Acceso a API");
});
test("el simulador de entrevistas explica por que no analiza y no lo apunta", () => {
  const e = leerFuente("app/app/entrevistas/page.tsx");
  return e.includes("if (!res.ok || !data.feedback)") && !e.includes('data.feedback || "No se pudo analizar."');
});
// Antes también exigía el aviso "solo Pro": el 21 oct 2026 Michel decidió que
// invite cualquiera (ver la prueba "invitar a un amigo" más abajo).
test("los referidos no prometen lo que no se da y dicen qué se gana", () => {
  const r = leerFuente("app/app/referidos/Content.tsx");
  return !/\+10 CVs|ambos gan|ambos recib/.test(r) && r.includes("+5 envíos de CV y +1 foto con la cámara");
});
test("las alertas: un correo al dia como mucho, semanal de verdad y se pueden quitar", () => {
  const s = leerFuente("app/api/push/send-alerts/route.ts");
  const api = leerFuente("app/api/jobs/alertas/route.ts");
  const perfil = leerFuente("app/app/perfil/page.tsx");
  return s.includes("CASE WHEN frequency = 'weekly' THEN INTERVAL '7 days'") && s.includes("if (contact?.email && !yaTuvoCorreoHoy)")
    && api.includes("UPDATE job_alerts SET frequency") && perfil.includes("<MisAlertas />")
    && leerFuente("components/MisAlertas.tsx").includes('method: "DELETE"');
});

// Auditoria del 3 oct 2026: en au pair el boton de guardar solo estaba en el
// paso 4 y su aviso salia 13.000 px por encima, fuera de la pantalla del movil.
test("au pair: guardar esta en los cuatro pasos y el aviso sale junto al boton", () => {
  const a = leerFuente("app/app/au-pair/page.tsx");
  const barra = a.indexOf('className="sticky bottom-0 z-30');
  return barra > 0 && a.indexOf("onClick={guardar}") > barra && a.indexOf("{error || mensaje}") > barra
    && (a.match(/onClick=\{guardar\}/g) || []).length === 1;
});

// Los correos que invitan a pedir un enlace nuevo llevan ?email=: un enlace
// directo caduca en una hora y quien lo abre al dia siguiente se lo encuentra
// muerto. La pagina tiene que traer el correo relleno.
test("tras cambiar la contraseña se pide la bienvenida (cuentas que nunca confirmaron)", () =>
  leerFuente("app/auth/nueva-contrasena/page.tsx").includes("pedirBienvenida((await supabase.auth.getSession()).data.session?.access_token)"));
test("recuperar la contraseña acepta el correo en el enlace (?email=)", () =>
  leerFuente("app/auth/recuperar/page.tsx").includes('new URLSearchParams(window.location.search).get("email")'));
test("el registro enlaza las condiciones y la politica de privacidad (RGPD)", () => {
  const r = leerFuente("app/auth/registro/page.tsx");
  return r.includes('href="/terminos"') && r.includes('href="/privacidad"');
});

// Auditoria del 3 oct 2026, web publica: la portada describia un plan gratis
// que no existe ("2 consultas a Guzzi (total)", "Sin envios de CV"), vendia un
// "Dashboard de equipo" que no existe y una cifra inventada ("la media de
// nuestros usuarios es de 3 semanas"); el canonical del layout raiz mandaba
// todas las paginas a la portada; y las paginas de pais decian "0 ofertas".
test("la portada no promete lo que no es verdad", () => {
  const h = leerFuente("app/(home)/page.tsx");
  const fallos = [];
  if (/2 consultas a Guzzi \(total\)|Sin envíos de CV|Sin Guzzi ni envíos|No incluye Guzzi/.test(h)) fallos.push("plan gratis antiguo");
  if (!h.includes("${LIMITS.free.enviosCVDia} envíos de CV al día")) fallos.push("el plan gratis no sale de LIMITS");
  if (/Dashboard de equipo|media de nuestros usuarios|El 95% de esos CVs|reclutador abre el email/.test(h)) fallos.push("promesa sin respaldo");
  for (const p of ["app/auth/login/page.tsx", "app/auth/registro/page.tsx"]) {
    if (leerFuente(p).includes("reclutador abre el email")) fallos.push(`${p}: reclutador abre el email`);
  }
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});
// 22 oct 2026: sin ninguno, Search Console avisaba "Duplicada: el usuario no ha
// indicado ninguna versión canónica". El layout raíz pone "./", que Next resuelve
// con la ruta de cada página: nunca "/" (eso era mandarlas todas a la portada).
test("el canonical de la portada no lo heredan las demas paginas: cada una, el suyo", () =>
  (leerFuente("app/layout.tsx").match(/alternates:\s*\{\s*canonical:\s*"([^"]*)"/) || [])[1] === "./"
  && leerFuente("app/(home)/page.tsx").includes('alternates: { canonical: "https://buscaycurra.es" }'));
test("las paginas de pais no cuentan por su cuenta ni enseñan un 0", () => {
  const p = leerFuente("app/trabajar-en/[pais]/page.tsx");
  return p.includes("ofertasDe(await ofertasPorPais(), codigo)") && !p.includes('SELECT COUNT(*) FROM "JobListing"')
    && p.includes('totalOfertas ? totalOfertas.toLocaleString("es-ES") : "Miles"');
});

// Auditoria del 3 oct 2026: con mala cobertura el autoguardado del perfil se
// disparaba antes de cargar y BORRABA telefono, ciudad, provincia, CP y sector.
test("el perfil no se autoguarda antes de cargar ni se guarda vacio", () => {
  const p = leerFuente("app/app/perfil/page.tsx");
  const api = leerFuente("app/api/perfil/actualizar/route.ts");
  return p.includes("if (!userId || cargando || !tocadoRef.current) return;") && p.includes("tocadoRef.current = true;")
    && api.includes('Object.values(cambios).every((v) => v === "")');
});
// Auditoria del 3 oct 2026: apuntar una candidatura a mano en el pipeline
// contaba como CV enviado y agotaba el cupo del dia; y "envios de hoy" contaba
// tambien cancelados, fallidos y rebotados.
test("las candidaturas apuntadas a mano no gastan cupo ni salen como envios", () => {
  const pipe = leerFuente("app/app/pipeline/page.tsx");
  const tracker = leerFuente("lib/cv-sender/tracker.ts");
  const hoy = leerFuente("app/api/cv-sender/envios-hoy/route.ts");
  return /company_email: CORREO_ANOTACION_MANUAL,\s*job_title: [^\n]+\n\s*status: "cancelado"/.test(pipe)
    && tracker.includes("company_email.neq.${CORREO_ANOTACION_MANUAL}")
    && hoy.includes('.in("status", ESTADOS_QUE_GASTAN_CUOTA)');
});

// Auditoria del 3 oct 2026: /api/reviews (sin sesion) gastaba Google Places de
// pago con cada empresa nueva; un anonimo podia agotar el tope del dia.
test("las reseñas solo piden Google Places con sesion y lo guardan 7 dias", () => {
  const s = leerFuente("app/api/reviews/route.ts");
  return s.includes("google: (await getUserId(request).catch(() => null)) ? await getGooglePlaceData(company) : null")
    && s.includes("await cacheSet(clave, datos, 7 * 24 * 3600)");
});
// Y el centinela comprueba cada mañana que, con la clave publica, ninguna
// tabla de Supabase con datos de personas devuelva filas.
test("el centinela vigila que ninguna tabla de Supabase quede abierta", () => {
  const r = leerFuente("lib/centinela/recorrido.ts");
  return r.includes("R9. Con la clave pública") && r.includes('const PUBLICAS = new Set(["ofertas"])');
});

// gpt-oss escribe guiones U+2011: se ven igual pero el correo de la firma o una
// fecha copiados al CV dejan de ser texto normal (auditoria del 3 oct 2026).
test("las respuestas de la IA gratuita salen con guiones normales", () =>
  ["lib/guzzi/llm.ts", "lib/cv-sender/cv-personalizer.ts"].every((p) =>
    leerFuente(p).includes(".replace(/[\\u2010\\u2011]/g, \"-\")")));
test("la ficha de una oferta no se inventa un porcentaje de compatibilidad", () =>
  !/match:\s*85/.test(leerFuente("app/api/jobs/detail/route.ts")));

// 4 oct 2026: "Mándame mi currículum y carta de presentación a este correo de
// empresa rrhh@sofidel.com" acababa pidiendo empresa y puesto para redactar
// una carta, y con la respuesta mandaba a buscar la oferta. Guzzi no sabia
// enviar a un correo. Ahora lo prepara, lo enseña y lo envia con un "si".
test("Guzzi envia el CV a un correo que le das, y solo tras un si", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salidas = [".sello-intents4.cjs", ".sello-envio-correo.cjs"];
  try {
    for (const [entrada, salida] of [["lib/guzzi/intents.ts", salidas[0]], ["lib/guzzi/envio-correo.ts", salidas[1]]]) {
      execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    }
    const { detectIntent } = await import(`../${salidas[0]}?${Date.now()}`);
    const ec = await import(`../${salidas[1]}?${Date.now()}`);
    const fallos = [];
    const f1 = "Mándame mi currículum y carta de presentación a este correo de empresa rrhh@sofidel.com";
    if (detectIntent(f1, [{ role: "user", text: f1 }]) !== "enviar_correo") fallos.push("la frase de Michel no se entiende como envio");
    if (ec.empresaDelCorreo("rrhh@sofidel.com") !== "Sofidel") fallos.push("no saca la empresa del correo");
    const prop = ec.textoPropuesta({ email: "rrhh@sofidel.com", empresa: "Sofidel", puesto: null });
    const h = (f) => [{ role: "user", text: f1 }, { role: "gusi", text: prop }, { role: "user", text: f }];
    if (detectIntent("Sofidel nombre de empresa y puesto peon", h("Sofidel nombre de empresa y puesto peon")) !== "enviar_correo") fallos.push("no recoge el puesto");
    if (detectIntent("sí, envíalo", h("sí, envíalo")) !== "enviar_correo_confirmar") fallos.push("el si no confirma");
    if (detectIntent("no, espera", h("no, espera")) !== "enviar_correo_cancelar") fallos.push("el no no cancela");
    if (detectIntent("sí, envíalo", [{ role: "user", text: "sí, envíalo" }]) === "enviar_correo_confirmar") fallos.push("un si sin propuesta envia");
    if (detectIntent("mi correo es pepe@gmail.com", [{ role: "user", text: "mi correo es pepe@gmail.com" }]) === "enviar_correo") fallos.push("dar tu propio correo dispara un envio");
    const chat = leerFuente("app/api/gusi/chat/route.ts");
    if (!chat.includes('preIntent === "enviar_correo_confirmar"') || !chat.includes("${BASE_INTERNA}/api/cv-sender/send")) fallos.push("la ruta no envia por /api/cv-sender/send");
    fallos.forEach((f) => console.log(`     ↳ ${f}`));
    return fallos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    for (const s of salidas) { try { unlinkSync(s); } catch { /* da igual */ } }
  }
});

// 4 oct 2026: el servidor solo escuchaba en la IP del contenedor (Docker pone
// en HOSTNAME su identificador) y las llamadas internas a localhost fallaban:
// ningun envio desde Guzzi salio nunca. Las pruebas de codigo pasaban.
test("el servidor escucha en todas las direcciones y nadie se llama por localhost", () => {
  const arranque = leerFuente("scripts/docker-start.sh");
  const sueltos = [];
  const recorrer = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (e.name !== "node_modules" && !e.name.startsWith(".")) recorrer(p); continue; }
      if (/\.(ts|tsx)$/.test(e.name) && /fetch\(\s*[`"']http:\/\/localhost:3000/.test(leerFuente(p))) sueltos.push(p);
    }
  };
  recorrer("app"); recorrer("lib");
  sueltos.forEach((p) => console.log(`     ↳ ${p} llama a localhost:3000`));
  return arranque.includes("export HOSTNAME=0.0.0.0") && arranque.indexOf("export HOSTNAME=0.0.0.0") < arranque.indexOf("exec node server.js")
    && sueltos.length === 0 && leerFuente("lib/centinela/recorrido.ts").includes("R10. Guzzi envía el CV a un correo");
});

// 6 oct 2026 (centinela): dos personas confirmaron su cuenta y se quedaron sin
// bienvenida. El cliente de Supabase canjea solo el ?code= al arrancar; el
// segundo canje de la pagina fallaba y se tomaba por "sin sesion" aunque la
// hubiera. Ademas, la bienvenida dependia solo del navegador: ahora el servidor
// completa cada 10 minutos las que falten.
test("la bienvenida no depende solo del navegador", () => {
  const cb = leerFuente("app/auth/callback/page.tsx");
  const pend = leerFuente("app/api/auth/bienvenidas-pendientes/route.ts");
  const ruta = leerFuente("app/api/auth/welcome/route.ts");
  const cron = leerFuente("scripts/vps/crontab.txt");
  return cb.includes("const yaHaySesion = error ? !!(await supabase.auth.getSession()).data.session : false;")
    && cb.includes("if (error && !yaHaySesion)")
    && /darBienvenida\(u\.id[,)]/.test(pend) && ruta.includes("darBienvenida(userId, cuerpo)")
    && /\*\/10 \* \* \* \* .*bienvenidas-pendientes\.sh/.test(cron);
});

// 23 oct 2026 (aprobado por Michel): 81 cuentas confirmadas de antes de la red
// de seguridad nunca recibieron la bienvenida. Se les da con cuidado: en horario
// de aviso, a tandas, sin comerse el cupo de correos, nunca a cuentas de prueba
// y sin duplicar el aviso de ofertas de quien ya se hizo uno.
test("las bienvenidas atrasadas salen a tandas, en horario y sin duplicar avisos", () => {
  const pend = leerFuente("app/api/auth/bienvenidas-pendientes/route.ts");
  const w = leerFuente("lib/onboarding/dar-bienvenida.ts");
  const cron = leerFuente("scripts/vps/crontab.txt");
  const bucle = pend.slice(pend.indexOf("let hechas = 0;"));
  return pend.includes('if (antiguas && !probar && !enHorarioDeAviso()) return')
    && /pendientes\.slice\(0, MAX_ANTIGUAS_POR_PASADA\)/.test(bucle)
    && /if \(antiguas && !\(await quedaSitioParaLoQuePuedeEsperar\(\)\)\) break;/.test(bucle)
    && /DE_PRUEBA = \/buscaycurra\|@\(resend/.test(pend) && pend.includes('.neq("plan", "free")')
    && w.includes("opciones.aunqueSeaAntigua ||")
    && /SELECT 1 FROM job_alerts WHERE user_id = \$1 LIMIT 1[\s\S]{0,200}if \(!yaTieneAlerta\)/.test(w)
    && /\n15 9 \* \* 1-5 .*bienvenidas-antiguas\.sh/.test(cron);
});
// 6 oct 2026: la comprobacion de salario del centinela contaba sueldos de mas
// de 200.000 sin mirar la moneda y daba falsas alarmas. Ahora prueba la misma
// formula que el buscador con rangos conocidos.
test("el centinela prueba la formula real del filtro de salario", () => {
  const c = leerFuente("app/api/admin/centinela/route.ts");
  const b = leerFuente("app/api/jobs/search/route.ts");
  return c.includes("salarioMinimoSql(\"t.texto\")") && c.includes("CASOS_SALARIO") && !c.includes(">= 200000")
    && b.includes("const SALARIO_MINIMO_SQL = salarioMinimoSql();");
});
// 6 oct 2026: Supabase tenia 2 correos de confirmacion por hora y cortaba
// registros sin que nadie lo supiera; Resend tiene 100 al dia, 3.000 al mes y
// pausa la cuenta con mas del 4 % de rebotes. El centinela avisa antes de
// llegar, la pagina de registro apunta cada registro cortado, y no se manda
// nada a dominios que no reciben correo.
test("el centinela vigila los limites de correo y nadie se queda sin registrarse sin saberlo", () => {
  const lim = leerFuente("lib/centinela/limites-correo.ts");
  const cent = leerFuente("app/api/admin/centinela/route.ts");
  const reg = leerFuente("app/auth/registro/page.tsx");
  return cent.includes("await limitesDeCorreo(anota)")
    // Plan Pro desde el 23 oct 2026: 50.000 al mes, sin tope diario (el diario es nuestro reparto).
    && /LIMITE_RESEND_DIA = 1600/.test(lim) && /LIMITE_RESEND_MES = 50000/.test(lim) && /LIMITE_REBOTES = 4/.test(lim) && /LIMITE_SUPABASE_HORA = 150/.test(lim)
    && lim.includes("claveRegistroCortado(hoy)")
    && reg.includes('fetch("/api/auth/registro-cortado"')
    && leerFuente("app/api/auth/registro-cortado/route.ts").includes("incrementar(claveRegistroCortado(");
});
// 6 oct 2026, decision de Michel: los CVs por una cuenta de Resend aparte (sus
// rebotes no pueden pausar las confirmaciones y alertas), y seguir gratis
// repartiendo: lo que puede esperar no se come el tope diario de 100.
test("los CVs pueden salir por una cuenta aparte y sus avisos de entrega se aceptan", () => {
  const es = leerFuente("lib/cv-sender/email-sender.ts");
  const ent = leerFuente("app/api/cv-sender/entrega/route.ts");
  const lim = leerFuente("lib/centinela/limites-correo.ts");
  return es.includes("process.env.RESEND_API_KEY_CV") && es.includes("const remitente = remitenteDeCVs();")
    && ent.includes("process.env.RESEND_WEBHOOK_SECRET_CV") && lim.includes('" (cuenta de CVs)"');
});
// 6 oct 2026: el panel decia "Suscriptores activos: 3" cuando eran 0 (la cuenta
// de Michel, la de demostracion y una regalada). Ahora cuenta Stripe + iPhone.
test("el panel cuenta como suscriptores solo a quien paga de verdad", () => {
  // Desde el 23 oct 2026 la regla vive en lib/metricas/suscriptores.ts (la usan el panel y el contador).
  const m = leerFuente("app/api/admin/metricas/route.ts") + leerFuente("lib/metricas/suscriptores.ts");
  return m.includes('getStripe().subscriptions.list({ status: estado') && !m.includes('if (plan !== "free" && p.subscription_status === "active") dePago++;')
    && leerFuente("app/api/admin/metricas/route.ts").includes("await suscriptoresDePago(perfiles || [])")
    && leerFuente("lib/centinela/recorrido.ts").includes('plan: "pro", subscription_status: "active"');
});
test("lo que puede esperar no se come el tope diario de Resend", () => {
  const smtp = leerFuente("lib/email/smtp-sender.ts");
  const alertas = leerFuente("app/api/push/send-alerts/route.ts");
  const puedeEsperar = (smtp.match(/puedeEsperar: true/g) || []).length;
  return smtp.includes("if (opciones.puedeEsperar && !(await quedaSitioParaLoQuePuedeEsperar()))")
    && puedeEsperar >= 3 && (smtp.match(/await apuntarCorreo\(\)/g) || []).length >= 2
    && alertas.includes("else await cacheDel(claveCorreo)")
    && leerFuente("lib/email/presupuesto-diario.ts").includes("LIMITE_RESEND_DIA - RESERVA");
});
test("no se manda correo a dominios que no lo reciben (CVs y avisos)", () => {
  const ds = leerFuente("lib/cv-sender/direccion-segura.ts");
  const smtp = leerFuente("lib/email/smtp-sender.ts");
  const motivo = ds.slice(ds.indexOf("export async function motivoParaNoEnviar"));
  return motivo.includes("await dominioSinCorreo(email)") && ds.includes('codigo !== "ENOTFOUND" && codigo !== "ENODATA"')
    && smtp.includes("await dominioSinCorreo(to)");
});
// La comprobacion R10 del centinela usaba un correo por dia y, pasandolo dos
// veces el mismo dia, la espera de 15 dias por empresa daba una falsa alarma.
test("el centinela usa un correo de prueba distinto en cada pasada (R10)", () =>
  leerFuente("lib/centinela/recorrido.ts").includes("delivered+recorrido-envio-${Date.now()}@resend.dev"));
test("Guzzi no reintenta Groq cuando la peticion no cabe (413)", () =>
  leerFuente("app/api/gusi/chat/route.ts").includes("if (res.status === 413) {"));
test("el registro explica el limite de correos de Supabase", () =>
  leerFuente("app/auth/registro/page.tsx").includes("sErr.status === 429"));

test("el envio a un negocio no usa correos de buscadores ni ciudad fija", () => {
  const ruta = leerFuente("app/api/gusi/send-cv-local/route.ts");
  const chat = leerFuente("app/api/gusi/chat/route.ts");
  return ruta.includes(`result.confidence === "high"`) && !ruta.includes(`"Tudela"`)
    && !/cvParsed\?\.nombre \|\| "Michel"/.test(chat) && !chat.includes(`|| "Empresa local"`);
});

// El byte de retroceso es invisible al leer el codigo y rompe cualquier regex
// donde se cuele. Ya paso una vez; que no vuelva a pasar sin avisar.
test("no hay bytes de retroceso (0x08) escondidos en las expresiones", () =>
  ![intentsSrc, leerFuente("lib/guzzi/envio-local.ts")].some((src) => src.includes(String.fromCharCode(8))));
test("el prompt aclara que el limite del tratado es DIARIO", () =>
  leerFuente("lib/guzzi/prompts.ts").includes("el limite del tratado es DIARIO"));


// ═══════════════════════════════════════════════════════════════
// BLOQUE NACIONALIDAD: que la respuesta dependa de quién pregunta
//
// POR QUE EXISTE. Tres fallos distintos, y ninguno daba error en pantalla:
//
//  1. La aplicacion usa "UK" para el Reino Unido y yo escribi "GB" en los
//     modulos nuevos. Resultado: el aviso de visado britanico no se disparaba
//     NUNCA, justo en el pais con mas ofertas de au pair. Un codigo mal escrito
//     no rompe nada visible; simplemente deja de aplicarse a alguien, en
//     silencio y para siempre.
//
//  2. El desplegable de nacionalidad reutilizaba la lista de DESTINOS, asi que
//     un argentino no encontraba Argentina y no podia decirnos de donde era.
//     Justo la persona para la que se hizo la funcion era la que no podia
//     usarla.
//
//  3. Se publicaba que un espanol puede pedir el Youth Mobility britanico
//     "cupo limitado, solicitar en enero". Espana no esta en ese programa. Le
//     daban hasta el mes para apuntarse a un visado que no existe para el.
//
// Estas comprobaciones no miran que la pagina cargue: miran que el dato sea el
// correcto para quien lo lee.
// ═══════════════════════════════════════════════════════════════
console.log("");
console.log("🌍 BLOQUE NACIONALIDAD: la respuesta depende de quien pregunta");

const puedesIr = leerFuente("lib/au-pair/puedes-ir.ts");
const movilidadSrc = leerFuente("lib/origen/movilidad.ts");
const nacionalidadesSrc = leerFuente("lib/origen/nacionalidades.ts");
const avisoSrc = leerFuente("components/origen/AvisoNacionalidad.tsx");
const requisitosSrc = leerFuente("lib/destinos/requisitos.ts");
const pasosSrc = leerFuente("lib/primeros-pasos.ts");

// 1. El codigo del Reino Unido
test('el Reino Unido se identifica como "UK", que es lo que usa la aplicacion', () =>
  puedesIr.includes('codigo: "UK"') && !puedesIr.includes('codigo: "GB"'));
test('realidadDe acepta tambien "GB" para que ninguna via se quede fuera', () =>
  puedesIr.includes('"GB" ? "UK"'));
test("movilidad.ts normaliza GB a UK", () =>
  movilidadSrc.includes("normalizarPais") && movilidadSrc.includes('if (c === "GB") return "UK"'));
test("el enlace oficial britanico esta indexado por UK, no por GB", () =>
  movilidadSrc.includes("  UK: {") && !movilidadSrc.includes("OFICIAL_POR_DESTINO.GB"));

// 2. Que cualquiera pueda decir de donde es
test("Argentina se puede elegir como nacionalidad", () =>
  nacionalidadesSrc.includes('codigo: "AR"'));
test("hay bastantes mas nacionalidades que destinos", () =>
  (nacionalidadesSrc.match(/codigo: "[A-Z]{2}"/g) || []).length >= 80);
test("el desplegable usa la lista de NACIONALIDADES, no la de destinos", () =>
  avisoSrc.includes("nacionalidadesAgrupadas") && !avisoSrc.includes("LISTA_PAISES"));

// 3. Los datos que estaban mal
test("ya no se dice que un espanol tenga cupo en el Youth Mobility britanico", () =>
  !/cupo limitado para españoles/i.test(pasosSrc));
test("se avisa de que el Youth Mobility NO incluye a Espana ni a la UE", () =>
  /Youth Mobility Scheme NO incluye a España/.test(pasosSrc));
test("a Espana le corresponde la subclase 462 australiana, no la 417", () =>
  pasosSrc.includes("subclase 462") &&
  pasosSrc.includes("work-holiday-462") &&
  !pasosSrc.includes("work-holiday-417"));
test("Nueva Zelanda es de 18 a 30 para espanoles, no hasta los 35", () =>
  !/Working Holiday Visa para españoles 18-35/.test(pasosSrc));
test("Canada ya no dice que Espana no tenga acuerdo de movilidad juvenil", () =>
  !/España no tiene acuerdo de movilidad juvenil con Canadá/.test(puedesIr));

// 4. Que exista ficha de cada destino y se enseñe. Eran 26; desde el 5 nov
// 2026 se cuentan contra lib/paises.ts, para que un país nuevo no entre sin ficha.
test("hay ficha de requisitos de cada pais de la app", () =>
  new Set((requisitosSrc.match(/codigo: "([A-Z]{2})"|destinoUE\("([A-Z]{2})"/g) || [])).size ===
    [...leerFuente("lib/paises.ts").matchAll(/^  ([A-Z][A-Z]): \{/gm)].length);
test("la ficha de requisitos se pinta en la pagina publica del pais", () =>
  leerFuente("app/trabajar-en/[pais]/page.tsx").includes("<RequisitosPais"));
test("las fichas separan quien es de la UE de quien no", () =>
  requisitosSrc.includes("siEresDeLaUE") && requisitosSrc.includes("siNoEresDeLaUE"));


// ═══════════════════════════════════════════════════════════════
// BLOQUE SALARIOS: que no demos por medido lo que es una estimacion
//
// POR QUE EXISTE. La pantalla de salarios etiquetaba las estimaciones como
// "INE 2026" en TODOS los paises. Para Alemania o Japon eso era citar al
// Instituto Nacional de Estadistica espanol como fuente de sueldos que no
// publica, y que ademas no salian de ahi: se calculan cogiendo la referencia
// espanola y multiplicandola por la razon entre salarios minimos.
//
// Ademas se pintaba "8.540 ofertas" para camarero desde una tabla fija. Ese
// recuento no lo hemos medido nunca.
//
// Y el codigo del Reino Unido otra vez: la pantalla manda "GB", el fichero de
// salarios minimos tiene "UK". No encontraba el dato britanico, el factor salia
// 1,00 y los sueldos de Londres se ensenaban identicos a los de Madrid.
// ═══════════════════════════════════════════════════════════════
console.log("");
console.log("💶 BLOQUE SALARIOS: estimacion y medicion no son lo mismo");

const salariosPage = leerFuente("app/app/salarios/page.tsx");
const salariosApi = leerFuente("app/api/salarios/route.ts");

test("no se atribuye al INE una cifra que no es del INE", () =>
  !/badge: "INE 2026"/.test(salariosPage) && !/: "INE 2026"\}/.test(salariosPage));
test("las estimaciones se llaman estimaciones", () =>
  salariosPage.includes('"Estimación"'));
test("el recuento de ofertas solo se ensena si de verdad se ha medido", () =>
  salariosPage.includes("topMedido") && salariosPage.includes('d.fuente === "ofertas"'));
test("el codigo de pais se normaliza (GB y UK son el mismo sitio)", () =>
  salariosApi.includes("normalizarPais"));
test("se avisa cuando no tenemos datos del pais en vez de ensenar los espanoles", () =>
  salariosApi.includes("sinDatos") && salariosPage.includes("sinDatos"));


// ═══════════════════════════════════════════════════════════════
// BLOQUE PALETA: que la aplicacion se parezca a si misma
//
// POR QUE EXISTE. Medido: 3.760 colores escritos a mano y 122 valores
// distintos, con una paleta oficial de nueve. Lo peor eran CINCO grises casi
// identicos para la misma tarjeta (#1e212b, #161922, #252836, #1a1d2e,
// #1a1f2e) repartidos por 93 ficheros. La diferencia entre ellos no la ve
// nadie, pero al cambiar de pantalla el fondo saltaba sin motivo: por eso cada
// pagina parecia de una aplicacion distinta.
//
// Y el aviso de cookies —el elemento mas visible de la web, sale en todas las
// paginas— estaba pintado de azul #2563EB y naranja #F97316, colores que la
// cabecera del fichero llamaba "de marca" y no lo son.
//
// Ahora hay una escala de tres superficies con papeles distintos y un solo
// color de borde. Esto vigila que siga asi: si aparece un gris nuevo, salta
// aqui antes de que se reproduzca por veinte ficheros.
// ═══════════════════════════════════════════════════════════════
console.log("");
console.log("🎨 BLOQUE PALETA: que no vuelvan los cinco grises");

function contarEnFuentes(patron) {
  let n = 0;
  const raices = ["app", "components"];
  const pila = [...raices];
  while (pila.length) {
    const dir = pila.pop();
    let entradas;
    try { entradas = readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entradas) {
      const ruta = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (!/node_modules|\.next/.test(ruta)) pila.push(ruta); continue; }
      if (!/\.tsx?$/.test(e.name)) continue;
      try { n += (readFileSync(ruta, "utf8").match(patron) || []).length; } catch { /* ignorar */ }
    }
  }
  return n;
}

// Los grises que se retiraron. Si vuelve alguno, es que alguien se invento otro
// fondo de tarjeta en vez de usar el que hay.
for (const gris of ["#1a1d2e", "#1a1f2e"]) {
  test(`no ha vuelto el gris de tarjeta ${gris}`, () =>
    contarEnFuentes(new RegExp(gris, "gi")) === 0);
}
// Los bordes sueltos.
for (const borde of ["#2d3748", "#374151", "#334155"]) {
  test(`no ha vuelto el borde suelto ${borde}`, () =>
    contarEnFuentes(new RegExp(borde, "gi")) === 0);
}
// #252836 es una superficie (--color-superficie2), no un borde. Usarlo como
// borde fue justo el error que se colo al limpiar esto la primera vez.
test("#252836 no se usa como borde (es superficie, no linea)", () =>
  contarEnFuentes(/solid\s+#252836/gi) === 0);

// El aviso de cookies, con los colores de la marca y no con los de otra.
//
// Se quitan los comentarios antes de mirar: la cabecera del fichero NOMBRA los
// colores que se retiraron para explicar por que, y sin esto la comprobacion se
// pillaba a si misma y fallaba por un texto explicativo.
function sinComentarios(fuente) {
  return fuente.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
}
const cookieSrc = sinComentarios(leerFuente("components/CookieBanner.tsx"));
test("el aviso de cookies usa el verde de marca", () =>
  cookieSrc.includes("#22c55e"));
test("el aviso de cookies ya no usa el azul ni el naranja de fuera de paleta", () =>
  !/#2563EB/i.test(cookieSrc) && !/#F97316/i.test(cookieSrc));

// La paleta calida de texto. Habia DOS jerarquias de texto corriendo a la vez:
// la fria (#f1f5f9/#94a3b8/#64748b), que documenta CLAUDE.md y usan 80
// ficheros, y una calida sin documentar (#f0ebe0/#b0a890/#9a9378) que estaba
// solo en trece pero incluia el panel principal y la tarjeta de oferta, o sea
// lo que mas se ve al entrar. Se unifico a la fria.
for (const calido of ["#f0ebe0", "#b0a890", "#9a9378", "#504a3a", "#7ed56f"]) {
  test(`no ha vuelto el tono calido ${calido}`, () =>
    contarEnFuentes(new RegExp(calido, "gi")) === 0);
}

// LOS CUATRO RAYOS. La API del panel mandaba EMOJI como nombre de icono
// ("sparkles", "documento", "lupa", "grafico") y el cliente los resuelve con un
// switch que espera nombres en mayusculas. Ninguno encajaba, asi que los cuatro
// caian en `default: <Zap/>` y las cuatro acciones rapidas salian con el MISMO
// RAYO, para cuatro cosas distintas. Michel lo vio a simple vista.
const dashSrc = leerFuente("app/api/dashboard/route.ts");
test("la API del panel manda nombres de icono, no emoji", () =>
  /icon: "SPARKLES"/.test(dashSrc) &&
  !/icon: "[\u{1F300}-\u{1FAFF}\u2600-\u27BF]/u.test(dashSrc));
test("los cuatro atajos del panel llevan iconos distintos", () => {
  const iconos = [...dashSrc.matchAll(/\{ icon: "([A-Z0-9]+)"/g)].map(m => m[1]);
  return iconos.length >= 4 && new Set(iconos).size === iconos.length;
});
// El panel es lo primero que se ve al entrar y tardaba 6,8 s (30 sep 2026):
// seis consultas independientes, una detras de otra, cinco de ellas a Supabase.
// 12 nov 2026: la cifra de ofertas de hoy sale de ofertasNuevasHoy() (Redis),
// que sigue yendo dentro del mismo Promise.all que el resto.
test("el panel lanza sus consultas a la vez, no en fila", () =>
  /await Promise\.all\(\[[\s\S]{0,400}(getPool\(\)|ofertasNuevasHoy\(\))/.test(dashSrc) &&
  !/await supabaseAdmin\s*\.from\("cv_sends"\)/.test(dashSrc));
test("el respaldo de icono desconocido avisa en vez de callarse", () =>
  leerFuente("app/app/bienvenida/BienvenidaClient.tsx").includes("icono desconocido"));

// El menu era un arcoiris de nueve colores con glow de neon, y ninguno
// significaba nada. Ahora el color dice si estas o no en esa seccion.
const navSrc = leerFuente("components/AppNavWrapper.tsx");
test("los iconos del menu ya no llevan glow de neon", () =>
  !navSrc.includes("filter: `drop-shadow"));
// Lo que se protege es que el color dependa SOLO de si estas en la seccion.
// Con el diseño de neon (7 nov 2026) el verde de "activo" es el lima #a3e635
// de los bocetos; la regla es la misma: un color si estas, el gris si no.
test("el color del icono del menu depende de si la seccion esta activa", () =>
  /const color = activo \? "#[0-9a-f]{6}" : "#94a3b8"/.test(navSrc));

// El logo sigue siendo el icono de la app. El avatar es el Guzzi de HUBI en
// vídeo (18 dic 2026, Michel: fuera la cabeza de Blender). Sin muted y
// playsInline el iPhone no lo reproduce solo.
test("el logo es el icono de siempre y el avatar es el Guzzi de HUBI", () => {
  const avatar = leerFuente("components/GuzziAvatar.tsx");
  return leerFuente("components/LogoGusano.tsx").includes("/icon-192.png")
    && avatar.includes('"/guzzi/idle.mp4"') && /<video[^>]*\bloop\b[^>]*\bmuted\b[^>]*\bplaysInline\b/.test(avatar)
    && avatar.includes('u.lang = "es-ES"')
    && !readdirSync("components/guzzi").includes("GuzziCabeza.tsx") && !readdirSync("public/guzzi").includes("avatar");
});

// El Guzzi del chat no se quita al hablar: se queda en una franja y hace lo que
// está haciendo (18 dic 2026, Michel: «quitaste los dos… si está enviando
// currículum hace un movimiento distinto»). El de la cabecera sigue fuera.
test("el Guzzi del chat se queda al hablar y se mueve según la tarea", () => {
  const chat = leerFuente("components/GusiChat.tsx");
  const esc = leerFuente("components/guzzi/EscenarioGuzzi.tsx");
  return /\{modoIncrustado && logueado && \(\s*<EscenarioGuzzi[^>]*plegado=\{!verEscenario\} tarea=\{tareaGuzzi\}/.test(chat)
    && /enviando \? "celebrating" : generando \? "working"/.test(leerFuente("components/ChatSendPanel.tsx"))
    && /enDirecto \? \{ estado: "working"/.test(chat)
    && /cargando \? \{ estado: "making"/.test(chat) && (chat.match(/festejar\(\);/g) || []).length >= 3
    && !/GuzziAvatar size=\{40\}/.test(chat)
    && /if \(plegado\) \{/.test(esc) && esc.includes('despierto ? "idle" : "waking"');
});

// EL CHAT CABE EN VERTICAL (18 dic 2026, Michel: «tengo que ponerlo en horizontal»).
// overflow-clip no deja que un hijo de un flex se estreche como hacía
// overflow-hidden: sin min-w-0, la fila de atajos estiraba el chat a 1.896 px en
// un móvil de 360 y Guzzi y el botón de llamar quedaban fuera de la pantalla.
// Y descolgar siempre a mano, como en Meta AI: también con Guzzi plegado. Un solo botón, el de
// la cabecera, que siempre se ve (19 dic 2026, Michel: «salen dos teléfonos, lo duplicaste»).
test("el chat de Guzzi cabe en un móvil en vertical y siempre se puede llamar, con un solo botón", () => {
  const fuentes = ["app/app/gusi/page.tsx", "components/GusiChat.tsx"].map(leerFuente).join("\n");
  const clips = fuentes.split("\n").filter((l) => l.includes("overflow-clip"));
  const esc = leerFuente("components/guzzi/EscenarioGuzzi.tsx");
  const chat = leerFuente("components/GusiChat.tsx");
  return clips.length >= 3 && clips.every((c) => c.includes("min-w-0"))
    && !esc.includes('aria-label="Llamar a Guzzi"') && !/alLlamar/.test(esc + chat)
    && (chat.match(/aria-label="Llamar a Guzzi"/g) || []).length === 1
    && /flex flex-wrap items-center gap-2 mt-2/.test(esc)
    && /<Phone className="w-4 h-4" aria-hidden="true" \/>Llamar/.test(chat);
});

// AVISOS DE GUZZI EN EL MÓVIL (19 dic 2026). Van por Firebase (lib/push-nativo.ts) a la app de
// Android 1.0.10. La web solo pide el token a esa versión o posteriores: las anteriores no llevan
// google-services.json y se cerrarían. Por eso la versión que anuncia la app (appendUserAgent)
// tiene que ser la de build.gradle, y la configuración de Firebase no va al repositorio público.
// En el móvil el aviso es de Guzzi y abre su chat. Las pruebas de verdad: pruebas/avisos-movil.mjs.
test("avisos de Guzzi en el móvil: Firebase solo en la app 1.0.10+, misma versión en todas partes, nada secreto en el repositorio", () => {
  const cap = leerFuente("capacitor.config.ts");
  const gradle = leerFuente("android/app/build.gradle");
  const manifiesto = leerFuente("android/app/src/main/AndroidManifest.xml");
  const avisos = leerFuente("components/AvisosMovil.tsx");
  const envio = leerFuente("lib/push-sender.ts");
  const alertas = leerFuente("app/api/push/send-alerts/route.ts");
  const ua = cap.match(/appendUserAgent: "BuscayCurra-Android\/([\d.]+)"/)?.[1];
  const version = gradle.match(/versionName "([\d.]+)"/)?.[1];
  return !!ua && ua === version
    && /^android\/app\/google-services\.json$/m.test(leerFuente(".gitignore"))
    && manifiesto.includes('android.permission.POST_NOTIFICATIONS')
    && /default_notification_icon"\s+android:resource="@drawable\/ic_aviso"/.test(manifiesto)
    && leerFuente("android/app/src/main/res/drawable/ic_aviso.xml").includes("<vector")
    && /return a > 1 \|\| \(a === 1 && \(b > 0 \|\| c >= 10\)\);/.test(avisos)
    && envio.search(/sub\.endpoint\.startsWith\("fcm:"\)/) > -1
    && envio.search(/sub\.endpoint\.startsWith\("fcm:"\)/) < envio.search(/initVapid\(\);\s+await webpush/)
    && /startsWith\("fcm:"\)\s*\?\s*\{ title: `🐛 Guzzi: \$\{titulo\}`, body: cuerpo, url: "\/app\/gusi" \}/.test(alertas)
    && !/BEGIN PRIVATE KEY|AIza[0-9A-Za-z_-]{30}/.test(leerFuente("lib/push-nativo.ts") + avisos);
});

// LA ZONA DE LAS ALERTAS (19 dic 2026). LOWER(city) LIKE '%malaga%' no casaba con "Málaga" y no
// usaba el índice: 11 s por consulta, cortes a los 15 s y 1-4 avisos de cada 100 alertas.
test("alertas de ofertas: la ciudad sin tildes y por el índice, en las nuevas y en el inventario", () => {
  const alertas = leerFuente("app/api/push/send-alerts/route.ts");
  return !/^(?!\s*\/\/).*LOWER\((city|province)\) LIKE/m.test(alertas)
    && /translate\(\$\{col\}, '\$\{ACCENT_FROM\}', '\$\{ACCENT_TO\}'\)/.test(alertas)
    && (alertas.match(/condicionZona\((bpIdx|invParams\.length)\)/g) || []).length === 2
    && /location\.split\(","\)\[0\]/.test(alertas);
});

// CHAT DE ALTO FIJO (18 dic 2026). Con minHeight la página crecía con la conversación y en
// el móvil la cabecera (Llamar, Nueva) se iba por arriba. Solo se desplazan los mensajes.
test("el chat de Guzzi no crece con la conversación: cabecera y caja de escribir siempre a la vista", () => {
  const pagina = leerFuente("app/app/gusi/page.tsx");
  const chat = leerFuente("components/GusiChat.tsx");
  return /className="alto-chat flex pt-14"/.test(pagina)
    && /\.alto-chat \{ height: calc\(100vh - var\(--barra-inferior, 0px\)\); height: calc\(100dvh - var\(--barra-inferior, 0px\)\); \}/.test(pagina)
    && !/minHeight: "100dvh"/.test(pagina)
    && !/scrollIntoView/.test(chat)
    && /new ResizeObserver\(\(\) => bajarAlFinal\(\)\)/.test(chat);
});

// LA VOZ DE GUZZI SIN CORTES (18 dic 2026). En un Android, el micro cogía a Guzzi por el
// altavoz, el modelo creía que le interrumpían y se callaba; y cada segundo de llamada
// repintaba la conversación entera. Colchón al sonar, mensajes en orden, puerta de eco,
// empezar a oír cuesta más y la lista de mensajes no se repinta por el reloj.
test("la llamada con Guzzi suena seguida: colchón, orden, puerta de eco y chat sin repintar", () => {
  const v = leerFuente("lib/guzzi/voz-en-directo.ts");
  const chat = leerFuente("components/GusiChat.tsx");
  const conf = leerFuente("lib/empresas/voz.ts");
  return /const COLCHON_S = 0\.\d+;/.test(v) && Number(v.match(/const COLCHON_S = (0\.\d+);/)?.[1]) >= 0.15
    && /const cuando = r\.siguiente > ahora \? r\.siguiente : ahora \+ COLCHON_S;/.test(v)
    && v.includes('ws.binaryType = "arraybuffer";') && !/ws\.onmessage = async/.test(v)
    && /if \(suenaGuzzi && !puertaEco\(r, f\)\) f = 0;/.test(v)
    && conf.includes('startOfSpeechSensitivity: "START_SENSITIVITY_LOW"')
    && /const listaMensajes = useMemo\(\(\) => mensajes\.map\(/.test(chat) && /\{listaMensajes\}/.test(chat);
});

// TUTORIALES (18 dic 2026). Cada vídeo que anuncia /tutoriales tiene que estar
// en public/tutoriales con su portada; si no, la página enseña un reproductor vacío.
test("cada vídeo de /tutoriales existe con su portada", () => {
  const ids = [...leerFuente("lib/tutoriales.ts").matchAll(/id: "([a-z0-9-]+)", dur:/g)].map((m) => m[1]);
  const hay = new Set(readdirSync("public/tutoriales"));
  return ids.length >= 5 && ids.every((id) => hay.has(`${id}.mp4`) && hay.has(`${id}.jpg`));
});
// Y se tienen que encontrar: del 18 al 30 dic 2026 solo los enlazaba el pie, y Michel
// entró a buscarlos y no los vio.
test("los tutoriales se ven en la portada, en los menús y en la pantalla que enseñan", () => {
  const ids = new Set([...leerFuente("lib/tutoriales.ts").matchAll(/id: "([a-z0-9-]+)", dur:/g)].map((m) => m[1]));
  const boton = (f) => ids.has((leerFuente(f).match(/<BotonTutorial id="([a-z0-9-]+)"/) ?? [])[1]);
  return /<TarjetaTutorial v=\{v\}/.test(leerFuente("app/(home)/page.tsx")) && leerFuente("app/(home)/page.tsx").includes('href="#videos"')
    && (leerFuente("components/PublicHeader.tsx").match(/href="\/tutoriales"/g) ?? []).length === 2
    && leerFuente("components/AppNavWrapper.tsx").includes('href="/tutoriales"')
    && boton("app/app/curriculum/Content.tsx") && boton("app/app/entrevistas/page.tsx");
});

// SEMANA GRATIS (18 dic 2026). Esencial y Pro, solo la primera vez: el cobro mira
// TODAS las suscripciones que tuvo (no solo las activas) y si Stripe falla no
// regala la semana. Empresa no lleva prueba. Precios lo dice en las dos tarjetas.
test("la semana gratis es solo la primera vez y se anuncia en precios", () => {
  const co = leerFuente("app/api/stripe/checkout/route.ts");
  const pl = leerFuente("lib/plan-limits.ts");
  const pr = leerFuente("app/precios/page.tsx");
  return /export const DIAS_PRUEBA = 7;/.test(pl) && /PLANES_CON_PRUEBA = \["esencial", "pro"\]/.test(pl)
    && /status: "all"/.test(co) && /yaTuvoSuscripcion = suscripciones\.data\.length > 0/.test(co)
    && /catch \(stripeErr\) \{\s*\/\/[^\n]*\n\s*yaTuvoSuscripcion = true;/.test(co)
    && /PLANES_CON_PRUEBA as readonly string\[\]\)\.includes\(plan\) && !yaTuvoSuscripcion/.test(co)
    && /trial_period_days: DIAS_PRUEBA/.test(co) && !/trial_period_days: 7/.test(co)
    && (pr.match(/btn: `Probar \$\{DIAS_PRUEBA\} días gratis`, prueba: true/g) || []).length === 2;
});

// CORREOS DE LA SEMANA GRATIS (18 dic 2026). La campaña va una vez por persona,
// solo a gratis reales (sin pruebas, sin empresas, sin quien ya pagó) y con la
// marca escrita tras salir el correo; si la marca falla, se para la tanda. El
// aviso de fin de prueba no va a quien ya canceló. Los dos dicen cómo no pagar.
test("los correos de la semana gratis van una vez, a quien toca y dicen cómo no pagar", () => {
  const sg = leerFuente("app/api/marketing/semana-gratis/route.ts");
  const fp = leerFuente("app/api/marketing/fin-prueba/route.ts");
  const em = leerFuente("lib/email/smtp-sender.ts");
  return /!esCuentaDePrueba\(u\.email\)/.test(sg) && /!p\.stripe_customer_id && p\.plan_source !== "revenuecat"/.test(sg)
    && /!empresas\.has\(p\.id\) && !correosEmpresa\.has/.test(sg) && /!avisados\.has\(p\.id\)/.test(sg)
    && /if \(!salio\) \{ fallidos\+\+; continue; \}/.test(sg) && /if \(errorMarca\) throw/.test(sg) && /if \(errorMarca\) throw/.test(fp)
    && /if \(s\.cancel_at_period_end \|\| s\.cancel_at\) continue;/.test(fp) && /!subsAvisadas\.has\(p\.sub\)/.test(fp)
    && /no pagas nada\. Te avisamos antes del primer cobro/.test(em) && /cancélalo antes de esa fecha y no se te cobra nada/.test(em)
    && /marketing\/semana-gratis/.test(leerFuente("scripts/vps/semana-gratis.sh") || "") && /marketing\/fin-prueba/.test(leerFuente("scripts/vps/fin-prueba.sh") || "");
});

// LLAMAR A GUZZI (18 dic 2026). Hablar con él en tiempo real: apagado salvo
// GUZZI_LLAMADA=1, el gratis no tiene minutos (le salen las ventajas), la clave
// no sale del servidor y la pantalla tiene silenciar y colgar de verdad.
// El gratis tiene una llamada de prueba corta, con tope para todos los gratis juntos al día:
// así la pérdida máxima está acotada (Michel: «no podemos dejar perder nunca»).
test("llamar a Guzzi: apagada sin interruptor, gratis con prueba corta y tope diario, sin clave en el navegador", () => {
  const ruta = leerFuente("app/api/gusi/llamada/route.ts");
  const conf = leerFuente("lib/guzzi/llamada.ts");
  const gratis = Number((conf.match(/free:\s*(\d+)/) || [])[1]);
  return ruta.includes('process.env.GUZZI_LLAMADA !== "1"') && ruta.includes('ventajas: "llamada"')
    && gratis >= 0 && gratis <= 5 && /TOPE_GRATIS_DIA = \d+;/.test(conf) && ruta.includes("cabeEnCupoGratis(segundos, TOPE_GRATIS_DIA)")
    && conf.includes("De precios y planes, solo si pregunta, y lo consultas antes")
    && !/GEMINI_API_KEY/.test(leerFuente("components/guzzi/LlamadaGuzzi.tsx") + leerFuente("lib/guzzi/voz-en-directo.ts"));
});
// 22 dic 2026: Michel, en una llamada, preguntó por sus derechos y por el sueldo de un camarero en
// Navarra, y Guzzi no lo sabía. La prueba con la web entera, en pruebas/guzzi-sabe.mjs.
test("Guzzi sabe de sueldos y de leyes: INE por comunidad, neto bien calculado y la redacción del BOE que está en vigor", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salidas = [".sello-oficial.cjs", ".sello-neto.cjs", ".sello-saber.cjs", ".sello-leyes.cjs", ".sello-para-voz.cjs"];
  const fallos = [];
  const ok = (que, bien) => { if (!bien) fallos.push(que); };
  try {
    ["lib/salarios/oficial.ts", "lib/salarios/neto.ts", "lib/guzzi/saber.ts", "lib/guzzi/leyes.ts", "lib/guzzi/llamada.ts"].forEach((entrada, i) =>
      execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--external:pg", "--external:redis", "--external:ioredis",
        `--outfile=${salidas[i]}`, "--log-level=error"], { stdio: "pipe", shell: true }));
    const [O, N, S, L, V] = await Promise.all(salidas.map((s) => import(`../${s}?${Date.now()}`)));

    const nav = O.sueldoOficial("camarero", "Navarra"), esp = O.sueldoOficial("camarero");
    ok(`camarero en Navarra: ${nav?.anual}`, nav?.comunidad === "Navarra" && nav.anual > 21000 && nav.anual < 25500 && nav.anual > esp.anual);
    ok("camarera de pisos no es de limpieza", O.oficioEnTexto("camarera de pisos en Mallorca") === "limpieza" && O.comunidadEnTexto("Mallorca") === "Baleares");
    ok("Tudela no es Navarra", O.comunidadEnTexto("en Tudela") === "Navarra");
    ok("un oficio que no existe da cifra", O.sueldoOficial("astronauta") === null);
    ok("alguna media queda por debajo del salario mínimo", !/ (\d{3}|1\.[0-3]\d\d)[,.]/.test(O.mediasDeEspana()));
    // Contraste con TaxDown y Merca2 (22 dic 2026): 24.000 → 1.599,80 €/mes; 28.000 → 1.818,13; 30.000 → 1.927.
    for (const [b, mes] of [[24000, 1599.8], [28000, 1818.1], [30000, 1927]]) ok(`neto de ${b}`, Math.abs(N.netoEspana(b).neto / 12 - mes) < 2);
    ok("por debajo de 15.876 € se retiene IRPF", N.netoEspana(15800).irpf === 0);

    const version = (norma, vigor, texto) => `<version id_norma="${norma}" fecha_publicacion="${vigor}" fecha_vigencia="${vigor}"><p class="articulo">Artículo 37.</p><p class="parrafo">3. Permisos:</p><p class="parrafo">${texto}</p><p class="parrafo">4. Otro.</p><p class="nota_pie">Se modifica.</p></version>`;
    const xml = version("A", "20200101", "b) Dos días.") + version("B", "20261126", "b) Diez días.") + version("C", "20300101", "b) Veinte días.");
    const hoy = L.redaccionEnVigor(xml, "20261222"), antes = L.redaccionEnVigor(xml, "20261001");
    ok("no lee la redacción que está en vigor hoy", hoy?.cambio === "B" && hoy.parrafos.includes("b) Diez días.") && antes?.cambio === "A" && !hoy.parrafos.some((x) => x.includes("Se modifica")));
    ok("se sale del apartado que toca", L.parrafosDe(hoy, { apartados: "3" }).join("|") === "3. Permisos:|b) Diez días.");
    const articulos = (t) => (L.asuntoLegal(t) || []).map((x) => x.art).join(",");
    for (const [frase, art] of [["se ha muerto mi abuela", "a37"], ["voy a ser padre", "a48"], ["me han despedido", "a56"], ["no me han pagado la nómina", "a29"], ["dime los derechos que tengo", "a4"], ["cuántas vacaciones tengo", "a38"]]) {
      ok(`«${frase}» no lleva el artículo ${art}`, articulos(frase).split(",").includes(art));
    }
    for (const frase of ["trabajo de enfermera en un hospital", "permiso de trabajo en Alemania", "busco jornada completa", "quiero darme de baja", "hola"]) ok(`«${frase}» se va a la ley`, articulos(frase) === "");
    ok("el sueldo en la oferta", ["¿es obligatorio poner el sueldo en la oferta?", "¿me pueden preguntar cuánto cobraba antes?"].every((q) => articulos(q) === "a5" && S.pideDatos(q))
      && !S.pideDatos("búscame ofertas de camarero con buen sueldo") && !S.pideDatos("manda mi CV a esa oferta aunque no ponga el sueldo"));
    // Sin ninguna IA contestaba con el saludo: ahora, los datos, sin lo que es para el modelo.
    const seco = S.datosSinIA("-------- LO QUE DICE HOY LA LEY --------\nSi pregunta por esto, contéstale.\nEstatuto, artículo 37\n- b bis) Diez días laborables\n\nCÓMO FUNCIONA EN BUSCAYCURRA\n- Au pair");
    ok("sin IA no da los datos limpios", /Estatuto, artículo 37\n- b bis\) Diez días laborables$/.test(seco) && !/contéstale|----|Au pair/.test(seco)
      && !/localReply\(intent, cvParsed\)(;| \})/.test(leerFuente("app/api/gusi/chat/route.ts").split("const sinIA = ")[1]?.split("};").slice(1).join("};") || "localReply(intent, cvParsed);"));
    // En la llamada leía los enlaces y «barra app barra reviews».
    const dicho = V.paraVoz(`${S.MAPA_APP}\nEstatuto, artículo 59 (en vigor). Enlace: https://www.boe.es/buscar/act.php?id=BOE-A-2015-11430#a59\n[tus envíos](/app/envios)`);
    ok(`la llamada lee direcciones: ${dicho.match(/https?:|\/app\/\S*/)?.[0]}`, !/https?:|\/app\//.test(dicho) && /Reseñas de empresas ·/.test(dicho) && /artículo 59/.test(dicho) && /tus envíos$/.test(dicho));
    ok("la respuesta puede llevar buscaycurra.com", leerFuente("app/api/gusi/chat/route.ts").includes('reply.replace(/buscaycurra\\.com\\b/gi, "buscaycurra.es")'));
    ok("una búsqueda se toma por una pregunta de sueldos", !S.pideDatos("busco trabajo de camarero que paguen bien, sueldo 1.500") && S.pideDatos("¿me puede la empresa obligar a trabajar en festivo?"));

    const chat = leerFuente("app/api/gusi/chat/route.ts");
    ok("la llamada puede confirmar envíos pendientes", chat.includes("const history = consulta ? [] : historialDelChat;") && /consulta && \/\^\(send_cv\|enviar\)\//.test(chat));
    ok("la llamada no consulta", leerFuente("components/guzzi/LlamadaGuzzi.tsx").includes('fc.name === "consultar"') && leerFuente("lib/guzzi/llamada.ts").includes("HERRAMIENTA_BUSCAR, HERRAMIENTA_CONSULTAR"));
    ok("la calculadora no usa el neto bueno", leerFuente("app/api/salarios/calculadora/route.ts").includes("netoEspana(bruto)"));
  } catch (e) {
    fallos.push(`no se pudo probar: ${e.message.slice(0, 160)}`);
  } finally {
    for (const s of salidas) { try { unlinkSync(s); } catch { /* da igual */ } }
  }
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});
test("llamar a Guzzi: silenciar corta el micro y colgar devuelve los minutos", () => {
  const voz = leerFuente("lib/guzzi/voz-en-directo.ts");
  const pantalla = leerFuente("components/guzzi/LlamadaGuzzi.tsx");
  return voz.includes("t.enabled = !si") && voz.includes("audioStreamEnd")
    && pantalla.includes('"Silenciar"') && pantalla.includes(">Colgar<") && pantalla.includes('accion: "colgar"');
});
// 24 dic 2026: en el iPhone del cuñado de Michel no salía la llamada (solo estaba para admins).
// Al abrirla a todos: permiso antes de la primera (Apple 5.1.2(i) y RGPD), la política de
// privacidad lo cuenta y el iPhone recupera el audio que para él solo.
test("llamar a Guzzi: permiso antes de la primera, en la política de privacidad, y el audio del iPhone vuelve solo", () => {
  const voz = leerFuente("lib/guzzi/voz-en-directo.ts");
  const pantalla = leerFuente("components/guzzi/LlamadaGuzzi.tsx");
  const google = leerFuente("app/privacidad/page.tsx").match(/<strong[^>]*>Google<\/strong>[^\n]*/)?.[0] || "";
  return pantalla.includes("if (!permisoDado()) { setPidePermiso(true); return; }") && pantalla.includes("Google (Gemini)")
    && /si llamas a Guzzi/.test(google) && /tu voz/.test(google)
    && (voz.match(/audioEnMarcha\(r\)/g) || []).length >= 4 && voz.includes('addEventListener("ended"')
    && pantalla.includes("if (logueado) cargar();");
});
// 19 dic 2026: la llamada de Michel «se colgaba sola». Era el tope de 12 al día, gastado por
// las pruebas con su cuenta, y la pantalla solo decía «Vas demasiado rápido».
test("llamar a Guzzi: el tope del día no es para admins, no cuenta intentos sin pase y dice por qué", () => {
  const ruta = leerFuente("app/api/gusi/llamada/route.ts");
  return ruta.includes("const conTope = !esAdmin(u)") && ruta.includes("devolverIntento(\"llamada-guzzi\", u.id)")
    && !ruta.includes("RATE_LIMIT_MESSAGE") && /error: TOPE_DIA/.test(ruta)
    && (ruta.match(/return sinPase\(/g) || []).length >= 4
    && leerFuente("lib/rate-limit-user.ts").includes("r.decr(");
});
// 19 dic 2026: Apple rechazó la 1.0.9 de iPhone porque se cerraba al abrir. Codemagic pasó solo
// a Xcode 27, y con el kit de iOS 27 una app sin escenas (UIScene) no arranca.
test("el iPhone se compila con Xcode fijado y para si el kit de iOS 27 llega sin escenas", () => {
  const cm = leerFuente("codemagic.yaml");
  return !/^\s*xcode:\s*latest/m.test(cm) && /^\s*xcode:\s*26\.\d/m.test(cm)
    && cm.includes("Comprobar el kit de iOS") && cm.includes("UIApplicationSceneManifest");
});
// 19 dic 2026: en una llamada, Guzzi le dijo a Michel «no tengo acceso a tu currículum» y a
// «búscame trabajo en Tudela» contestó «¿de qué?». A la llamada no le llegaba nada de la
// persona y al chat, cinco líneas del CV. La prueba con la base, en pruebas/guzzi-conoce.mjs.
test("Guzzi conoce a su usuario: el CV entero en el chat y en la llamada, sin teléfono, correo ni apellidos", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-perfil-guzzi.cjs";
  const fallos = [];
  try {
    execFileSync("npx", ["esbuild", "lib/guzzi/perfil-usuario.ts", "--bundle", "--format=cjs", "--platform=node",
      "--external:pg", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}?${Date.now()}`);
    const t = m.textoDelCv?.({ nombre: "Ana", apellidos: "Secreta", email: "ana@example.com", telefono: "611223344",
      fotoUrl: "https://example.com/foto.png", ciudad: "Tudela",
      perfilProfesional: "Puntual desde 2012-2013. Escríbeme a ana@example.com o llámame al +34 611 22 33 44.",
      experiencia: [{ puesto: "Camarera", empresa: "Bar Uno", fechas: "01.2014-03.2015", descripcion: "Barra y sala. Tel. 611-223-344" }, { puesto: "Carretillera", empresa: "Almacén Dos", fechas: "2020-2023" }],
      formacion: [{ titulo: "Carné de carretillero", centro: "Centro Tres" }], idiomas: [{ idioma: "Inglés", nivel: "B1" }] }) || "";
    for (const x of ["Ana", "Tudela", "Camarera", "Bar Uno", "Carretillera", "Almacén Dos", "Carné de carretillero", "Inglés B1", "Puntual desde 2012-2013", "01.2014-03.2015", "Barra y sala"]) {
      if (!t.includes(x)) fallos.push(`no lleva «${x}»`);
    }
    for (const x of ["Secreta", "ana@example.com", "611223344", "611 22 33 44", "611-223-344", "foto.png"]) if (t.includes(x)) fallos.push(`se cuela «${x}»`);
    if (t.indexOf("Carretillera") > t.indexOf("Camarera")) fallos.push("lo antiguo va antes que lo reciente");
    if (m.textoDelCv?.(null) !== "") fallos.push("sin CV inventa algo");
  } catch (e) {
    fallos.push(`no se pudo probar: ${e.message.slice(0, 120)}`);
  } finally {
    try { unlinkSync(salida); } catch { /* no se llegó a crear */ }
  }
  const chat = leerFuente("app/api/gusi/chat/route.ts");
  const ruta = leerFuente("app/api/gusi/llamada/route.ts");
  const llamada = leerFuente("lib/guzzi/llamada.ts");
  if (!chat.includes("perfilParaGuzzi(userId, cvCrudo)") || !chat.includes("perfil?.texto")) fallos.push("el chat no lleva el perfil");
  if (!chat.includes("ofertasParaTi({ ...cvCrudo, ciudad: ciudadBusqueda }")) fallos.push("«búscame trabajo en X» no busca por el CV");
  if (!ruta.includes("configuracionLlamada(perfil?.texto")) fallos.push("la llamada no lleva el perfil");
  if (/required:\s*\["puesto"\]/.test(llamada) || !llamada.includes("if (!puesto) return porSuCv(ciudad)")) fallos.push("la llamada no busca sin puesto");
  if (leerFuente("lib/guzzi/perfil-usuario.ts").includes('"formData"')) fallos.push("vuelve a pedir la columna formData, que no existe");
  if (fallos.length) console.log("   ", fallos.join(" | "));
  return fallos.length === 0;
});
// Michel: «el permiso yo se lo he dado» y la llamada no tenía micrófono en la app de
// Android. Capacitor pide RECORD_AUDIO y MODIFY_AUDIO_SETTINGS a la vez y solo concede
// si salen los dos: sin declarar el segundo, Android lo deniega sin preguntar (18 dic 2026).
test("la app de Android deja el micrófono a la llamada (RECORD_AUDIO y MODIFY_AUDIO_SETTINGS)", () => {
  const manifiesto = leerFuente("android/app/src/main/AndroidManifest.xml");
  return manifiesto.includes('android.permission.RECORD_AUDIO"') && manifiesto.includes('android.permission.MODIFY_AUDIO_SETTINGS"')
    && leerFuente("capacitor.config.ts").includes('appendUserAgent: "BuscayCurra-Android/')
    && leerFuente("components/guzzi/LlamadaGuzzi.tsx").includes("BuscayCurra-Android\\/");
});
// Con la estructura de la voz de Meta AI, la que Michel toma de modelo (18 dic 2026).
test("llamar a Guzzi como la voz de Meta: silencio, último minuto, pantalla encendida y chat en directo", () => {
  const voz = leerFuente("lib/guzzi/voz-en-directo.ts");
  const pantalla = leerFuente("components/guzzi/LlamadaGuzzi.tsx");
  const chat = leerFuente("components/GusiChat.tsx");
  return voz.includes("SILENCIO_PREGUNTA") && voz.includes("SILENCIO_MUDO") && voz.includes("AVISO_ULTIMO_MINUTO")
    && voz.includes('wakeLock.request("screen")') && voz.includes("setAviso(motivo)")
    && pantalla.includes("Ver el chat") && pantalla.includes("Llamada con Guzzi en curso") && pantalla.includes("teOigo")
    && chat.includes("alTurno:") && chat.includes("Llamada terminada");
});

// LOS EMOJI QUE HACIAN DE ICONO. Michel mando capturas: en "Buscar y enviar
// CV" habia un cohete de emoji en el estado vacio y tres emoji mas en la franja
// (personas, billetes volando, diana). En "Mi CV", los botones eran un disquete,
// un tick, una papelera y una paleta de pintor. Se pintan distinto en cada
// telefono y no pegan con el resto, que usa iconos de trazo.
const EMOJI = /[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u;
test("no queda ningun emoji en Buscar y enviar CV", () =>
  !EMOJI.test(leerFuente("app/app/buscar/page.tsx")));
test("los botones de Mi CV usan iconos, no emoji", () => {
  const cv = leerFuente("app/app/curriculum/Content.tsx");
  return cv.includes("<Trash2") && cv.includes("<Save") && !/>\s*🗑/.test(cv);
});
test("el centinela de exito del CV sigue intacto (es logica, no adorno)", () =>
  leerFuente("app/app/curriculum/Content.tsx").includes('startsWith("✅")'));

// LAS PAGINAS DE PAIS TARDABAN 15 SEGUNDOS. Eran force-dynamic, asi que cada
// visita ejecutaba un COUNT sobre 2,3 millones de filas. Es la MISMA leccion que
// la portada aprendio en su dia: alli force-dynamic daba 5-16 s y pantalla negra
// al arrancar en iOS, que costo un rechazo de Apple. Son 52 paginas publicas de
// las que llegan por Google, asi que esto no puede volver.
for (const ruta of ["app/trabajar-en/[pais]/page.tsx", "app/trabajar-en/[pais]/[keyword]/page.tsx"]) {
  const src = leerFuente(ruta);
  test(`${ruta.split("/").slice(1, 3).join("/")} se sirve de cache, no en cada visita`, () =>
    src.includes("export const revalidate") && !src.includes('dynamic = "force-dynamic"'));
}
test("la portada sigue sirviendose de cache", () =>
  leerFuente("app/(home)/page.tsx").includes("export const revalidate"));

// EL MICROFONO DE LAS ENTREVISTAS. La aplicacion daba el dictado por
// soportado con solo ver que existia `webkitSpeechRecognition`. Dentro del
// WebView de iOS esa API EXISTE pero NO FUNCIONA (fallo 239816 de WebKit), asi
// que fallaba y mandaba al usuario a Ajustes a dar un permiso que no arreglaba
// nada. Y en Android era imposible: RECORD_AUDIO ni siquiera estaba declarado.
const vozSrc = leerFuente("components/VoiceInterview/VoiceRecorder.tsx");
test("el dictado usa el plugin nativo dentro de la app", () =>
  vozSrc.includes("@capgo/capacitor-speech-recognition") && vozSrc.includes("isNative()"));
test("ya no se da por bueno el API del navegador dentro del WebView", () =>
  vozSrc.includes('setModoVoz(SR ? "web" : "ninguno")') && !vozSrc.includes("setSoporteVoz(!!SR)"));
test("se piden permisos de verdad, no se supone que estan", () =>
  vozSrc.includes("requestPermissions"));
test("Android declara el permiso de microfono", () =>
  leerFuente("android/app/src/main/AndroidManifest.xml").includes("android.permission.RECORD_AUDIO"));

// Las cabeceras eran bloques de verde macizo a pantalla completa. Michel pidio
// el acabado suave de la tarjeta de "microfono bloqueado" para todo.
for (const pantalla of [
  "app/app/buscar/page.tsx",
  "app/app/curriculum/Content.tsx",
  "app/app/curriculum/guardados/page.tsx",
  "app/app/notificaciones/page.tsx",
  "app/app/empresas/page.tsx",
  "app/empleo/[puesto]/[ciudad]/page.tsx",
]) {
  // Ojo: solo se vigilan las CABECERAS a pantalla completa. Un boton con
  // degradado verde esta bien y no debe hacer fallar nada; el problema eran los
  // bloques de color macizo ocupando todo el ancho.
  test(`${pantalla.split("/").slice(2).join("/")} no lleva cabecera de verde macizo`, () =>
    !/<div\s*\n?\s*className="(?:py-\d+ px-\d+|px-\d+ py-\d+)[^"]*"\s*\n?\s*style=\{\{ background: "linear-gradient\(135deg, #22c55e/m
      .test(leerFuente(pantalla)));
}

// LAS PAGINAS DE EMPLEO POR CIUDAD. Se pre-generaban 80 al compilar para que
// la primera visita no tardase, pero en la compilacion no hay base de datos:
// salian con "0 ofertas" y se servian asi (18 oct 2026, "camarero en Madrid,
// 0 ofertas" con 232 abiertas). Ahora se generan al pedirlas, con una sola
// consulta rapida (ciudad primero, sin tildes; el puesto en el titulo) que
// cuenta y lista a la vez, y se guardan en Redis.
const empleoSrc = leerFuente("app/empleo/[puesto]/[ciudad]/page.tsx");
test("las paginas de empleo no se pre-generan sin base de datos", () =>
  !empleoSrc.includes("generateStaticParams") && empleoSrc.includes("export const dynamicParams = true"));
test("las paginas de empleo cuentan y listan en una sola consulta rapida", () =>
  empleoSrc.includes("ofertasParecidas(") && !empleoSrc.includes("description ILIKE")
    && /SELECT coalesce\(sum\(total\), 0\) FROM zona\)::int AS en_ciudad/.test(leerFuente("lib/job-search/ofertas-parecidas.ts")));
test("las paginas de empleo no se cachean para siempre", () =>
  empleoSrc.includes("export const revalidate"));

// LAS OFERTAS NO CADUCABAN NUNCA. La columna "expiresAt" se rellenaba y nadie
// la miraba: sin trabajo que actuara sobre ella, y con solo 1 de las 33
// consultas teniendola en cuenta, se acumulaban para siempre. Medido: 163.503
// ofertas con mas de tres meses ensenandose como activas. Y ocho de los diez
// extractores ni siquiera ponian la fecha.
test("existe el endpoint que retira las ofertas caducadas", () =>
  leerFuente("app/api/jobs/retirar-caducadas/route.ts").includes('"isActive" = false'));
// Programada en el crontab del VPS (limpiar-caducadas.sh, 05:30 UTC). Antes
// esta prueba leia .github/workflows/sync-jobs.yml, que no se ejecuta: GitHub
// solo lanza los calendarios programados desde main, y alli se desactivaron el
// 5 jul 2026. Daba por buena una programacion que no existia.
test("la limpieza esta programada, no depende de que alguien se acuerde", () =>
  /^[^#].*limpiar-caducadas\.sh/m.test(leerFuente("scripts/vps/crontab.txt")));
test("la columna de caducidad tiene valor por defecto", () =>
  leerFuente("db/migrations/004_caducidad_por_defecto.sql").includes("SET DEFAULT"));
test("los fallos del sincronizador se cuentan en vez de perderse", () => {
  const w = leerFuente("lib/job-search/sync-worker.ts");
  return w.includes("anotarFallo") && !w.includes("} catch { return []; }");
});

// NO SE PODIA CERRAR SESION EN EL MOVIL. El menu usaba max-height con 100vh, y
// en el movil 100vh NO es lo que se ve: incluye la franja de las barras del
// navegador y del sistema. El menu se creia mas alto de lo que cabe y lo ultimo
// de la lista quedaba fuera de pantalla. "Cerrar sesion" es justo lo ultimo,
// detras de veinte entradas.
const cssGlobal = leerFuente("app/globals.css");
test("el menu del movil mide con dvh, que es lo que de verdad se ve", () =>
  // 12 nov 2026: acaba por encima de la barra de abajo, no a 80 px fijos.
  cssGlobal.includes("max-height: calc(100dvh - 72px - var(--barra-inferior, 0px))"));
test("y deja vh de respaldo, para no quedarse sin altura en navegadores viejos", () =>
  cssGlobal.includes("max-height: calc(100vh - 72px - var(--barra-inferior, 0px))"));
test("el menu respeta la barra inferior del iPhone", () =>
  cssGlobal.includes("env(safe-area-inset-bottom"));
test("con el menu abierto el fondo no se mueve", () =>
  leerFuente("components/AppNavWrapper.tsx").includes('document.body.style.overflow = "hidden"'));

// LOS ENVIOS QUE REVENTABAN NO DEJABAN RASTRO. El manejador `failed` del worker
// solo escribia en la consola: no marcaba la fila como fallida ni avisaba a
// nadie. Como "pendiente" GASTA CUOTA, cada envio reventado le comia un hueco
// del plan al usuario de forma permanente, por un CV que nunca salio. Medido al
// encontrarlo: 3 de 119 envios llevaban mas de 24 horas atascados.
const workerSrc = leerFuente("lib/cv-sender/worker.ts");
test("un envio fallido se marca como fallido, no se queda en pendiente", () =>
  workerSrc.includes('updateSendStatus(job.id as string, "fallido"'));
test("y solo cuando se han agotado los reintentos, no en el primero", () =>
  workerSrc.includes("job.attemptsMade < intentos"));
test("al usuario se le avisa de que su CV no salio", () =>
  workerSrc.includes('tipo: "cv_fallido"'));
test("hay rescate de envios colgados al arrancar el worker", () =>
  leerFuente("scripts/worker-entry.ts").includes("rescatarEnviosHuerfanos"));
test("el rescate usa los nombres de columna reales de cv_sends", () => {
  const r = leerFuente("lib/cv-sender/rescatar-huerfanos.ts");
  return r.includes('.eq("status", "pendiente")') && r.includes('"company_name"') === false
    && r.includes("company_name");
});

// UN CORREO DE CV SIN CV. El adjunto iba en un condicional: si el PDF venia
// vacio, el correo salia IGUAL y se devolvia success:true. La empresa recibia
// "te mando mi CV" sin nada dentro, la persona lo veia como enviado, y gastaba
// cuota. Un fallo se reintenta; esto quema la oportunidad en silencio.
const mailSrc = leerFuente("lib/cv-sender/email-sender.ts");
test("no se manda un correo de CV sin el CV dentro", () =>
  mailSrc.includes("SIN CV adjunto") && mailSrc.includes("if (!cvData.cvPdfBuffer?.length)"));
test("el generador comprueba que lo que devuelve es un PDF de verdad", () =>
  leerFuente("lib/cv-generator/generate-pdf.ts").includes('!== "%PDF-"'));

// EL CANDADO ANTIDUPLICADOS SE ABRIA AL FALLAR. canSendToCompany metia el error
// de consulta en el mismo saco que "no hay historial": las dos cosas devolvian
// true. Un fallo pasajero de Supabase y la proteccion desaparecia, dejando
// mandar dos CV identicos a la misma empresa con minutos de diferencia. Eso es
// lo que hace que marquen a alguien como spam, y el dano se lo lleva su correo.
const trackerSrc = leerFuente("lib/cv-sender/tracker.ts");
test("el candado antiduplicados se cierra cuando falla, no se abre", () =>
  trackerSrc.includes("Se bloquea el envio por precaucion") &&
  !trackerSrc.includes("if (error || !data || data.length === 0)"));

// CAMBIAR DE PLAN EN STRIPE NO CAMBIABA EL PLAN. El evento
// customer.subscription.updated solo escribia subscription_status, y solo si
// venia de past_due: NUNCA tocaba la columna `plan`. Y como el checkout rechaza
// a quien ya tiene plan activo, el portal es la UNICA via para cambiarlo. Bajar
// de plan = pagar menos y conservar los limites de antes. Subir = pagar mas y
// quedarse con los de antes.
const stripeHook = leerFuente("app/api/stripe/webhook/route.ts");
test("el webhook de Stripe actualiza el PLAN al cambiar de suscripcion", () =>
  /customer\.subscription\.updated[\s\S]{0,2000}cambios\.plan = planActual/.test(stripeHook));
test("y avisa si el precio de Stripe no esta en el mapa de planes", () =>
  stripeHook.includes('planActual === "free"') && stripeHook.includes("Precio desconocido"));
// El webhook de Stripe no tiene activado invoice.payment_failed (30 sep 2026):
// el impago tiene que anotarse con el evento que si llega.
test("un impago en Stripe se anota aunque no llegue invoice.payment_failed", () =>
  /customer\.subscription\.updated[\s\S]{0,2500}suscripcion\.status === "past_due"[\s\S]{0,120}cambios\.subscription_status = "past_due"/.test(stripeHook));

// EL LIMITE SEMANAL DE ENVIOS NO SE COMPROBABA NUNCA. Estaba declarado y solo
// se usaba para calcular el mensual (semana*4). Y el mensaje del tope decia
// "El plan Pro te da 500 envios al mes" cuando el real son 1.400.
const rlSrc = leerFuente("lib/cv-sender/rate-limiter.ts");
test("el limite semanal de envios se aplica de verdad", () =>
  rlSrc.includes("limiteSemana") && rlSrc.includes("enviosCVSemana"));
test("el mensaje del tope no promete una cifra inventada", () =>
  !rlSrc.includes("te da 500 envíos al mes"));

// LA PAGINA DE PRECIOS PROMETIA UNA COSA Y EL CODIGO HACIA OTRA.
//
// Decia "Sin envios de CV" en el plan gratuito cuando el codigo da 3 al dia (28
// al mes), "3 busquedas por camara" cuando son 2, y "2 consultas a Guzzi
// (total)" cuando son 15 DIARIAS. Dos sitios escribiendo los mismos numeros por
// separado siempre acaban diciendo cosas distintas.
//
// Michel decidio que el plan gratuito SI debe enviar CV —es lo que nos separa de
// InfoJobs— asi que gana el codigo y la pagina se cuadra con el. Ahora ademas
// saca los numeros de LIMITS en vez de escribirlos.
const preciosSrc = leerFuente("app/precios/page.tsx");
const limitsSrc = leerFuente("lib/plan-limits.ts");

test("la pagina de precios saca los numeros del codigo, no a mano", () =>
  preciosSrc.includes('from "@/lib/plan-limits"') && preciosSrc.includes("LIMITS.free.enviosCVDia"));
test("el plan gratuito ya no dice que no puede enviar CV", () =>
  !preciosSrc.includes('badge: "Sin envíos de CV"') &&
  !/\{ t: "Envíos de CV", ok: false/.test(preciosSrc));
test("no se vende una API que no existe", () =>
  !/\{ t: "API e integraciones", ok: true/.test(preciosSrc));

// Y que los numeros de los planes DE PAGO sigan cuadrando con plan-limits.
// Hoy cuadran; esto es para que no se separen manana.
function limiteDe(plan, campo) {
  // OJO CON LAS PLANTILLAS DE JAVASCRIPT. La primera version construia la
  // expresion con backticks, y ahi \s y \d se quedan en "s" y "d": acababa
  // buscando "enviosCVDias*(d+)", que no casa con nada. Devolvia null y la
  // comprobacion fallaba sin que el codigo tuviera ningun problema — o sea, una
  // prueba que miente, que es peor que no tenerla. Con concatenacion normal los
  // escapes sobreviven.
  const bloque = limitsSrc.split(plan + ": {")[1] || "";
  const m = bloque.match(new RegExp(campo + ":\\s*(\\d+)"));
  return m ? m[1] : null;
}
for (const [plan, campo, texto] of [
  ["esencial", "enviosCVDia", "envíos CV/día"],
  ["esencial", "guzziMaxConsultasDia", "consultas/día a Guzzi"],
  ["pro", "enviosCVDia", "envíos CV/día"],
  ["pro", "guzziMaxConsultasDia", "consultas/día a Guzzi"],
]) {
  const n = limiteDe(plan, campo);
  test(`precios cuadra con el codigo: ${plan} ${texto} = ${n}`, () =>
    n !== null && preciosSrc.includes(`${n} ${texto}`));
}

// LA MOROSIDAD SOLO PROTEGIA A GUZZI. getPlanEfectivo() existia y era correcta,
// pero la llamaba UN solo sitio: el chat. Los otros ocho leian select("plan") a
// secas. Resultado: alguien dejaba de pagar el plan Pro y conservaba 50 envios
// de CV al dia, 30 fotos con GPT-4o —que se pagan a OpenAI— , entrevistas, 10
// CVs y 200 ofertas guardadas. Lo unico que perdia era el chat, o sea que lo
// unico protegido era justo lo mas caro y todo lo demas quedaba abierto.
const gates = [
  ["app/api/cv/guardar/route.ts", "planEfectivoDeUsuario"],
  ["app/api/jobs/guardar/route.ts", "planEfectivoDeUsuario"],
  ["app/api/entrevistas/chat/route.ts", "planEfectivoDeUsuario"],
  ["app/api/entrevistas/feedback/route.ts", "planEfectivoDeUsuario"],
  ["app/api/gusi/analyze-image/route.ts", "planEfectivoDeUsuario"],
  ["app/api/cv-sender/envios-hoy/route.ts", "getPlanEfectivo"],
  ["app/api/au-pair/send/route.ts", "getPlanEfectivo"],
  ["app/api/user/stats/route.ts", "getPlanEfectivo"],
  ["lib/cv-sender/rate-limiter.ts", "getPlanEfectivo"],
];
for (const [ruta, fn] of gates) {
  const corto = ruta.replace("app/api/", "").replace("/route.ts", "");
  test(`${corto} respeta el estado de la suscripcion`, () =>
    leerFuente(ruta).includes(fn));
}

// El plan Empresa se saltaba la lista negra: el atajo de "ilimitado" retornaba
// ANTES de comprobarla. El que mas envia era el unico que ignoraba a quien pidio
// no recibir CVs. Eso no es cuota, es una peticion de la otra parte.
test("la lista negra se comprueba ANTES del atajo del plan empresa", () => {
  const src = leerFuente("lib/cv-sender/rate-limiter.ts");
  return src.indexOf("isInBlacklist(companyEmail)") < src.indexOf('if (plan === "empresa")');
});

// La portada: la misma cifra salia dos veces con etiquetas distintas.
const homeSrc = leerFuente("app/(home)/page.tsx");
test("la portada no repite la misma cifra dos veces", () =>
  !homeSrc.includes("ofertas objetivo"));


// Se espera a que TODAS terminen. Antes había un setTimeout de 5 segundos a
// ciegas, que podía cortar comprobaciones a medias y dar el visto bueno sin
// haberlas hecho.
// ── NAVEGACION EN MOVIL ──────────────────────────────────────────────────────
//
// La barra de /app/* es `fixed top-0` y mide 56px, y no empuja el contenido:
// cada pagina tiene que dejarle sitio ella misma. La de detalle de oferta se
// quedo en py-6 (24px), asi que su primera fila —que era justo el boton de
// volver— aparecia DEBAJO de la barra. En el navegador se disimula porque el
// movil trae su propio boton de atras; dentro de la app del iPhone no hay
// ninguno, y el usuario se quedaba encerrado en la oferta.
const PAGINAS_APP = [
  "app/app/ofertas/[id]/OfertaDetalleClient.tsx",
  "app/app/au-pair/page.tsx",
  "app/app/admin/page.tsx",
  "app/app/emigrar/page.tsx",
];
for (const pagina of PAGINAS_APP) {
  test(`${pagina} deja sitio a la barra fija de 56px`, () => {
    const src = leerFuente(pagina);
    // pt-16 = 64px, pt-20 = 80px, pt-24 = 96px. Cualquiera pasa de 56.
    return src.includes("pt-16") || src.includes("pt-20") || src.includes("pt-24");
  });
}

// El iPhone no tiene boton de atras: la vista de detalle necesita el suyo, y
// tiene que poder pulsarse (Apple pide 44px) y funcionar aunque no haya
// historial, que es lo que pasa al abrir la oferta desde una notificacion.
const detalleSrc = leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx");
test("el detalle de oferta lleva flecha de volver", () =>
  detalleSrc.includes("<ArrowLeft") && detalleSrc.includes("router.back()"));
test("la flecha de volver se puede tocar con el dedo (44px)", () =>
  detalleSrc.includes('minHeight: "44px"'));
test("volver funciona aunque no haya historial (llegada por notificacion)", () =>
  detalleSrc.includes("window.history.length > 1"));


// ── ADZUNA: SOLO LOS PAISES QUE EXISTEN ──────────────────────────────────────
//
// Adzuna publica 19 paises. El calendario de sincronizacion pedia ademas
// Irlanda y Suecia, que no estan. El codigo no fallaba: caia a España por tres
// sitios a la vez -consultaba la API española, buscaba en ciudades españolas y
// etiquetaba el resultado con el pais pedido-, asi que guardaba ofertas de
// A Coruña, Vigo y Toledo como suecas. 6.820 en produccion. Quien filtraba por
// Suecia veia Galicia; quien filtraba por España no las veia.
//
// Esta comprobacion compara las dos listas. Es la que habria cazado aquello.
const syncSrc = leerFuente("lib/job-search/sync-worker.ts");

// Los paises de ADZUNA_COUNTRIES, tal cual estan escritos en el fuente.
const tablaAdzuna = syncSrc.split("const ADZUNA_COUNTRIES")[1] || "";
const cierre = tablaAdzuna.indexOf("};");
const paisesAdzuna = [...tablaAdzuna.slice(0, cierre).matchAll(/^  ([a-z]{2}):/gm)].map(m => m[1]);

// Los que piden DE VERDAD los scripts de Adzuna del crontab del VPS. Antes se
// leia el calendario de GitHub sync-jobs.yml, que no se ejecuta desde el 5 jul
// 2026: de alli se quito Suecia el 4 de septiembre y esta prueba se puso en
// verde, mientras /root/sync-adzuna-loop.sh la seguia pidiendo tres veces al dia.
const loopAdzuna = leerFuente("scripts/vps/sync-adzuna-loop.sh");
const plan19 = (leerFuente("scripts/vps/sync-adzuna-19.sh").match(/^PLAN="([^"]+)"/m) || [])[1] || "";
const paisesCalendario = [
  ...((loopAdzuna.match(/^for p in ([a-z ]+); do/m) || [])[1] || "").split(" "),
  ...plan19.split(" ").map(e => e.split(":")[0]),
].filter(Boolean);

test("la tabla de Adzuna tiene los 19 paises que publica", () =>
  paisesAdzuna.length === 19);

test("los scripts del VPS no piden a Adzuna paises que no existen", () => {
  const sobran = paisesCalendario.filter(p => !paisesAdzuna.includes(p));
  if (sobran.length) console.log("      sobran: " + sobran.join(", "));
  return sobran.length === 0 && paisesCalendario.length > 0;
});

test("el sincronizador se planta si el pais no esta en Adzuna", () =>
  syncSrc.includes("adzunaCubrePais") && syncSrc.includes("Adzuna no cubre"));


// ── LOS ENLACES A OFERTAS APUNTAN DONDE ESTAN LAS OFERTAS ────────────────────
//
// La portada leia sus seis ofertas de la tabla `ofertas` de Supabase, que lleva
// congelada desde el 5 de julio, pero la tarjeta enlaza a /app/ofertas/<id> y
// esa pagina consulta JobListing en la base propia. Dos espacios de
// identificador distintos: los seis enlaces estaban muertos.
//
// No daba error. Salian seis ofertas con su titulo y su empresa, y al pulsar
// cualquiera aparecia "Oferta no encontrada". Es lo primero que se ve al entrar.
const panelSrc = leerFuente("app/api/dashboard/route.ts");

// 12 nov 2026: el recuento de JobListing vive en lib/metricas/ofertas-nuevas-hoy.ts.
test("la portada lee las ofertas de JobListing, no de Supabase", () =>
  (panelSrc + leerFuente("lib/metricas/ofertas-nuevas-hoy.ts")).includes('FROM "JobListing"') && !panelSrc.includes('.from("ofertas")'));

test("un fallo leyendo las ofertas de la portada se ve en el registro", () =>
  panelSrc.includes("[dashboard] No se pudieron leer las ofertas"));

// ── EL BARRIDO DE ADZUNA ─────────────────────────────────────────────────────
//
// El sincronizador de siempre pide solo la pagina 1 de cada combinacion, asi
// que cada pasada vuelve a bajarse lo mismo: de 104.000 ofertas al dia solo
// 16.000 son nuevas. El barrido pagina el catalogo sin palabras clave.
const barridoSrc = leerFuente("app/api/jobs/sync-adzuna-barrido/route.ts");

test("el barrido de Adzuna existe y esta protegido por el secreto", () =>
  barridoSrc.includes("secretIguales") && barridoSrc.includes("barrerAdzuna"));

test("el barrido se reanuda por donde iba (guarda la pagina)", () =>
  barridoSrc.includes("guardarOffset") && barridoSrc.includes("leerOffset"));

test("el barrido no pide palabra clave ni ciudad", () => {
  const s2 = leerFuente("lib/job-search/sync-worker.ts");
  const fn = s2.split("export async function fetchAdzunaPagina")[1] || "";
  const cuerpo = fn.slice(0, fn.indexOf("anotarFallo"));
  return cuerpo.length > 0 && !cuerpo.includes("what=") && !cuerpo.includes("where=");
});


// ── LA NOTIFICACION DE "CV ENVIADO" NO LLEVA A UN ERROR ──────────────────────
//
// queue.ts genera el identificador de la COLA como "cv-<usuario>-<fecha>". El
// worker lo guardaba en datos.jobId, y destinoDeNotificacion prioriza ese campo
// sobre el mapa por tipo: montaba /app/ofertas/cv-8f3a...-1757, que no existe.
// La notificacion del envio —la accion mas importante que tenemos— acababa en
// "Oferta no encontrada" en 76 de cada 78 casos.
//
// Esta comprobacion EJECUTA la funcion en vez de mirar si el texto esta. Ya nos
// paso con el detector de intenciones de Guzzi: el sello daba por bueno un
// fichero con bytes de retroceso dentro porque solo comparaba posiciones.
test("destinoDeNotificacion no manda a una oferta inventada", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-destino.cjs";
  execFileSync("npx", ["esbuild", "lib/notificaciones/destino.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const { destinoDeNotificacion, esAlertaDesplegable } = await import(`../${salida}`);

  // 21 nov 2026 (Michel): lo que se pulsa es lo que se abre. Un aviso de envío
  // lleva a ESE envío (/app/envios/<id>, con su carta y su CV), no a la lista;
  // una alerta de una sola oferta, a esa oferta; la de varias, desplegada.
  const casos = [
    // Lo que rompia: identificador de la cola, no de una oferta. Ahora abre ese envío.
    [{ tipo: "cv_enviado", datos: { companyName: "Acme", colaJobId: "cv-8f3a-1757" } }, "/app/envios/cv-8f3a-1757"],
    // Las que ya estan guardadas con el nombre viejo: nunca una oferta; el último envío a esa empresa.
    [{ tipo: "cv_enviado", datos: { companyName: "Acme", jobId: "cv-8f3a-1757" } }, "/app/envios?empresa=Acme"],
    // Una oferta de verdad si tiene que llevar a la oferta.
    [{ tipo: "cv_enviado", datos: { jobId: "d92fd96823e08edc626d0c07" } }, "/app/ofertas/d92fd96823e08edc626d0c07"],
    // Y el destino explicito manda cuando no hay un envío concreto.
    [{ tipo: "cv_enviado", datos: { url: "/app/pipeline" } }, "/app/pipeline"],
    // «Han visto tu CV» y «No llegó»: ese envío, aunque el aviso viejo trajera la lista.
    [{ tipo: "cv_visto", datos: { envioId: "0b6f2c1e-1111-4222-8333-944455556666" } }, "/app/envios/0b6f2c1e-1111-4222-8333-944455556666"],
    [{ tipo: "cv_enviado", datos: { envioId: "0b6f2c1e-1111-4222-8333-944455556666", url: "/app/envios" } }, "/app/envios/0b6f2c1e-1111-4222-8333-944455556666"],
    [{ tipo: "cv_fallido", datos: { companyName: "Bar Pepe", colaJobId: "cv-u1-1757" } }, "/app/envios/cv-u1-1757"],
    // Alertas: una oferta → esa oferta; varias → el listado con esa alerta abierta.
    [{ id: "n1", tipo: "alerta_empleo", datos: { job_id: "abc", job_ids: "abc" } }, "/app/ofertas/abc"],
    [{ id: "n1", tipo: "alerta_empleo", datos: { job_id: "abc", job_ids: "abc,def,ghi" } }, "/app/notificaciones?abrir=n1"],
    // «Guzzi mandó tu CV a N empresas»: lo que mandó, no el chat.
    [{ tipo: "agente_auto", datos: {} }, "/app/envios"],
  ];

  let bien = true;
  for (const [n, esperado] of casos) {
    const r = destinoDeNotificacion(n);
    if (r !== esperado) { console.log(`      ${JSON.stringify(n.datos)} -> ${r} (se esperaba ${esperado})`); bien = false; }
  }
  if (esAlertaDesplegable({ tipo: "alerta_empleo", datos: { job_ids: "abc" } }) || !esAlertaDesplegable({ tipo: "alerta_empleo", datos: { job_ids: "a,b" } })) {
    console.log("      una alerta de una sola oferta se despliega en vez de abrir la oferta"); bien = false;
  }
  // La ficha del envío existe, solo la ve su dueño y enseña la carta y el CV.
  const api = leer("app/api/cv-sender/envio/route.ts"), ficha = leer("app/app/envios/[id]/page.tsx");
  if (!api.includes('.eq("user_id", userId)') || !ficha.includes("envio.carta") || !ficha.includes("El CV que se envió")) {
    console.log("      la ficha del envío no filtra por su dueño o no enseña la carta y el CV"); bien = false;
  }
  try { unlinkSync(salida); } catch {}
  return bien;
});


// ── LO QUE PIDE EL SQL Y LO QUE LEE EL JAVASCRIPT SE LLAMAN IGUAL ────────────
//
// Postgres devuelve los identificadores entrecomillados tal cual: "sourceUrl"
// vuelve como sourceUrl, no como sourceurl. El mapeo del buscador los leia en
// minusculas, asi que url, fecha y fuente llegaban vacias en TODAS las ofertas.
// No fallaba: las tarjetas salian, solo que sin enlace, sin fecha y sin origen.
//
// El de contactEmail ya se aliaseaba bien. Quien lo añadio no vio que los tres
// de arriba estaban rotos, y por eso esta comprobacion mira los cuatro.
const buscaSrc = leerFuente("app/api/jobs/search/route.ts");

for (const campo of ["sourceurl", "sourcename", "scrapedat", "contactemail"]) {
  test(`el buscador devuelve ${campo} (alias en el SQL, no camelCase)`, () => {
    // Si el JavaScript lo lee en minusculas, el SQL tiene que aliasearlo.
    if (!buscaSrc.includes("j." + campo)) return true;  // no se lee, nada que comprobar
    return buscaSrc.includes("AS " + campo);
  });
}

// ── LA CAMPANA CUENTA TODAS, NO SOLO LA PRIMERA PAGINA ───────────────────────
//
// Se pedian 50 notificaciones y se contaban las no leidas DE ESAS 50. Hay
// usuarios con 262: si sus 50 mas recientes estaban leidas, la campana marcaba
// cero teniendo 200 sin leer detras.
const rutaCampanaSrc = leerFuente("app/api/notifications/route.ts");

test("la campana cuenta las no leidas sobre todas las filas", () =>
  rutaCampanaSrc.includes('count: "exact", head: true'));


// ── LOS CALENDARIOS USAN UN SECRETO QUE EXISTE ─────────────────────────
//
// Al escribir el barrido puse secrets.SYNC_SECRET, que no existe: el que hay
// configurado es ADMIN_SECRET. Habria dado 401 todos los dias a las cinco de la
// mañana sin que nadie se enterase, porque un workflow que recibe 401 y sigue
// adelante termina en verde igual.
const SECRETOS_QUE_EXISTEN = ["ADMIN_SECRET", "GITHUB_TOKEN"];
for (const nombre of readdirSync(".github/workflows").filter(n => n.endsWith(".yml"))) {
  const src = leerFuente(".github/workflows/" + nombre);
  if (!src.includes("x-sync-secret")) continue;
  test(nombre + " usa un secreto que existe", () => {
    const usados = [...src.matchAll(/secrets[.]([A-Z_]+)/g)].map(m => m[1]);
    const raros = [...new Set(usados)].filter(u => !SECRETOS_QUE_EXISTEN.includes(u));
    if (raros.length) console.log("      secreto desconocido: " + raros.join(", "));
    return raros.length === 0;
  });
}

// ── EL FILTRO DE SALARIO NO PEGA NUMEROS ─────────────────────────────
//
// Borraba todo lo que no fuera digito y pegaba lo que quedaba:
//
//     "30000 - 30000"  ->  3000030000    pasaba cualquier filtro
//     "12 - 12"        ->  1212          no pasaba ninguno
//
// El salario se guarda casi siempre como rango: 488.699 ofertas vivas tienen
// esa forma. El filtro no filtraba, devolvia de todo, y el usuario se lo creia.
//
// Lo correcto es el PRIMER numero (el minimo del rango), quitando antes los
// separadores de miles o "£100,000" se queda en 100. Comprobado contra la base
// de produccion con los ocho formatos reales, millones incluidos.
const salarioSrc = leerFuente("app/api/jobs/search/route.ts");

test("el filtro de salario no concatena los numeros del rango", () =>
  !salarioSrc.includes("regexp_replace(salary, '[^0-9]'"));

// Desde el 6 oct 2026 la formula vive en lib/job-search/salario-sql.ts.
const salarioSqlSrc = leerFuente("lib/job-search/salario-sql.ts");
test("el filtro de salario se queda con el primer numero", () =>
  salarioSrc.includes("SALARIO_MINIMO_SQL = salarioMinimoSql()") && salarioSqlSrc.includes("from '[0-9]+'"));

test("el filtro de salario quita los separadores de miles antes", () =>
  salarioSqlSrc.includes("([0-9])[.,]([0-9]{3})"));

// ── LOS RESPALDOS NO SE SALTAN EL PAIS ───────────────────────────────
//
// El respaldo por ciudad filtraba solo por ciudad, y hay ciudades que se llaman
// igual en sitios distintos: Toledo esta en Castilla-La Mancha y en Ohio,
// Valencia en España y en Venezuela. Con Espana elegida podian llegar ofertas
// de Estados Unidos mientras el filtro seguia marcado en pantalla.
test("el respaldo por ciudad respeta el pais elegido", () =>
  salarioSrc.includes("condPais") && salarioSrc.includes("condPaisCuenta"));

// ── NINGUN PAIS DE LA APP SE QUEDA SIN SINCRONIZAR ─────────────────────
//
// La aplicacion ofrece 26 paises. Seis de ellos —Japon, Singapur, Grecia,
// Chequia, Hungria y Rumania— no estaban en ningun calendario, asi que nunca
// se sincronizaron. Su configuracion llevaba tiempo escrita en
// careerjet-countries.ts, entre 330 y 600 combinaciones cada uno, y nadie la
// llamaba.
//
// Japon acabo con 19 ofertas. Quien lo elegia entre los destinos abria la
// aplicacion y no encontraba nada, sin ningun aviso que lo explicara.
const paisesApp = [...leerFuente("lib/paises.ts").matchAll(/^  ([A-Z][A-Z]): \{/gm)].map(m => m[1].toLowerCase());
//
// Se cruzan con los paises que piden DE VERDAD los scripts del crontab del VPS.
// Antes se cruzaban con los calendarios de GitHub, y ahi Japon y Singapur ya
// "estaban" desde el 5 de septiembre... en un calendario que no se ejecuta: el
// script real de Careerjet seguia sin ellos. La prueba pasaba y Japon no crecia.
const scriptCareerjet = leerFuente("scripts/vps/sync-careerjet-parallel.sh");
// Latinoamérica entra por el barrido de Careerjet (5 nov 2026).
const planBarridoCj = (leerFuente("scripts/vps/sync-careerjet-barrido.sh").match(/^PLAN=\$\{1:-"([^"]+)"\}/m) || [])[1] || "";
const paisesSincronizados = new Set([
  ...((scriptCareerjet.match(/^countries="([a-z ]+)"/m) || [])[1] || "").split(" "),
  ...paisesCalendario,
  ...planBarridoCj.split(" ").map(e => e.split(":")[0]),
].filter(Boolean));

test("todos los paises de la app estan en algun script de sincronizacion del VPS", () => {
  const sinCubrir = paisesApp.filter(p => !paisesSincronizados.has(p));
  if (sinCubrir.length) console.log("      sin sincronizar: " + sinCubrir.join(", "));
  // Antes era "=== 26". Ahora: los de PAISES son los mismos que los de la lista.
  const enLista = (leerFuente("lib/paises.ts").match(/^  PAISES\.[A-Z]{2},/gm) || []).length;
  return paisesApp.length >= 26 && paisesApp.length === enLista && sinCubrir.length === 0;
});

// ── LOS PAISES DE LA APP QUE PUBLICA ADZUNA ENTRAN EN SU BARRIDO COMPLETO ─────
//
// Mexico estaba en el calendario corto (sync-adzuna-19.sh: palabra por ciudad,
// solo la pagina 1) pero no en el barrido, que es el que trae el catalogo
// entero. El 5 nov 2026 tenia 20.700 ofertas vivas de las ~162.000 que Adzuna
// publica alli.
const planBarrido = (leerFuente("scripts/vps/sync-adzuna-barrido.sh").match(/^PLAN=\$\{1:-"([^"]+)"\}/m) || [])[1] || "";
const paisesBarrido = new Set(planBarrido.split(" ").map(e => e.split(":")[0]).filter(Boolean));
test("los paises de la app que publica Adzuna estan en su barrido diario", () => {
  const faltan = paisesApp.filter(p => paisesAdzuna.includes(p) && !paisesBarrido.has(p));
  if (faltan.length) console.log("      fuera del barrido: " + faltan.join(", "));
  return paisesBarrido.size >= 15 && faltan.length === 0;
});

// ── LATINOAMERICA ENTRA POR EL BARRIDO DE CAREERJET ───────────────────────────
//
// Adzuna no cubre Colombia, Peru, Chile ni Argentina. Los paises de
// CAREERJET_BARRIDO tienen que estar en el plan del script y el script en el
// crontab; si no, la ruta existe y no la llama nadie (como le paso a Japon).
// Y su fuente se llama CAREERJET_XX, no EURES_: una oferta de Bogota no viene
// del portal europeo.
test("el barrido de Careerjet de Latinoamerica esta completo, en el crontab y sin la IP del servidor", () => {
  const worker = leerFuente("lib/job-search/sync-worker.ts");
  const tabla = worker.slice(worker.indexOf("export const CAREERJET_BARRIDO"), worker.indexOf("export async function barrerCareerjet"));
  const funcion = worker.slice(worker.indexOf("export async function barrerCareerjet"), worker.indexOf("/** Auto-detecta categoria"));
  const enTabla = [...tabla.matchAll(/^  ([a-z]{2}): \{ locale: "[a-z]{2}_([A-Z]{2})", lugares: \[([^\]]*)\]/gm)];
  // Cada búsqueda da como mucho ~1.000 distintas (repite pasada la página 10):
  // hacen falta varias ciudades por país y no más de 10 páginas por lugar.
  const pocasCiudades = enTabla.filter(m => (m[3].match(/"/g) || []).length / 2 < 6).map(m => m[1]);
  if (pocasCiudades.length) console.log("      con menos de 6 lugares: " + pocasCiudades.join(", "));
  const enPlan = new Set(planBarridoCj.split(" ").map(e => e.split(":")[0]));
  const faltan = enTabla.map(m => m[1]).filter(p => !enPlan.has(p));
  if (faltan.length) console.log("      fuera del plan: " + faltan.join(", "));
  return enTabla.length >= 4
    && enTabla.every(m => m[1] === m[2].toLowerCase())
    && pocasCiudades.length === 0
    && /export const PAGINAS_POR_LUGAR = 10;/.test(worker)
    && faltan.length === 0
    && leerFuente("scripts/vps/crontab.txt").includes("/root/sync-careerjet-barrido.sh")
    && funcion.includes("source: `CAREERJET_${pais.toUpperCase()}`")
    && !/\d{2,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}/.test(funcion.replace("127.0.0.1", ""))
    && !/fuenteVisible|CAREERJET_|"Careerjet"/.test(leerFuente("components/JobCard.tsx"));
});

// ── MEXICO TAMBIEN SE BARRE POR CAREERJET, ESTADO A ESTADO (6 nov 2026) ───────
//
// Adzuna daba 22.483 ofertas vivas de Mexico y Careerjet publica 163.700. Como
// cada busqueda se queda en ~1.000, hace falta preguntar por los 32 estados y
// por las alcaldias y municipios grandes; con cinco ciudades se perderia casi todo.
test("Mexico se barre por Careerjet: pais, sus 32 estados y las alcaldias grandes", () => {
  const worker = leerFuente("lib/job-search/sync-worker.ts");
  const tabla = worker.slice(worker.indexOf("export const CAREERJET_BARRIDO"), worker.indexOf("export async function barrerCareerjet"));
  const m = tabla.match(/^  mx: \{ locale: "es_MX", lugares: \[([^\]]*)\]/m);
  const lugares = m ? [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]) : [];
  const estados = ["Aguascalientes", "Baja California", "Baja California Sur", "Campeche", "Chiapas", "Chihuahua",
    "Coahuila", "Colima", "Durango", "Estado de Mexico", "Guanajuato", "Guerrero", "Hidalgo", "Jalisco", "Michoacan",
    "Morelos", "Nayarit", "Nuevo Leon", "Oaxaca", "Puebla", "Queretaro", "Quintana Roo", "San Luis Potosi", "Sinaloa",
    "Sonora", "Tabasco", "Tamaulipas", "Tlaxcala", "Veracruz", "Yucatan", "Zacatecas", "Ciudad de Mexico"];
  const faltan = estados.filter(e => !lugares.includes(e));
  if (faltan.length) console.log("      estados que faltan: " + faltan.join(", "));
  return lugares[0] === "Mexico"
    && faltan.length === 0
    && ["Miguel Hidalgo", "Coyoacan", "Guadalajara", "Monterrey", "Tijuana"].every(c => lugares.includes(c))
    && new Set(lugares).size === lugares.length
    && planBarridoCj.split(" ").includes("mx");
});

// ── EL DISEÑO DE NEÓN (7 nov 2026): BONITO, PERO TODO DE VERDAD ───────────────
//
// Michel trajo bocetos hechos con ChatGPT: le gustaba el aspecto, pero traían
// cifras sin fuente ("68 % de respuesta", "+12 %", "3,8 días"), tarjetas sin
// nada detrás ("Empresas top", "Nuevas tendencias"), un cajero a 90.000-140.000
// (el fallo de Adzuna) y "Visto" como si fuera seguro. Estas pruebas cuidan
// que el diseño nuevo siga enlazando a pantallas que existen y no invente nada.
const PANTALLAS_NEON = [
  "app/app/bienvenida/BienvenidaClient.tsx", "app/app/pipeline/page.tsx", "app/app/envios/page.tsx",
  "app/app/explorar/page.tsx", "components/AppNavWrapper.tsx", "components/neon/Neon.tsx",
];
/** ¿Hay una página en app/ para esta ruta? Con [segmentos] y (grupos) de Next. */
function existePagina(ruta) {
  const partes = ruta.split("?")[0].split("#")[0].replace(/\/$/, "").split("/").filter(Boolean);
  const buscar = (dir, resto) => {
    let entradas;
    try { entradas = readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    if (!resto.length) {
      if (entradas.some((e) => e.isFile() && /^page\.(tsx|ts|jsx|js)$/.test(e.name))) return true;
      return entradas.some((e) => e.isDirectory() && /^\(.+\)$/.test(e.name) && buscar(`${dir}/${e.name}`, resto));
    }
    return entradas.some((e) => e.isDirectory() && (
      e.name === resto[0] ? buscar(`${dir}/${e.name}`, resto.slice(1))
        : /^\[.+\]$/.test(e.name) ? buscar(`${dir}/${e.name}`, resto.slice(1))
        : /^\(.+\)$/.test(e.name) ? buscar(`${dir}/${e.name}`, resto) : false));
  };
  return buscar("app", partes);
}
test("diseño de neón: cada enlace de las pantallas nuevas lleva a una pantalla que existe", () => {
  const rotos = [];
  for (const f of PANTALLAS_NEON) {
    const src = leerFuente(f);
    if (!src) { rotos.push(`${f} no se puede leer`); continue; }
    const rutas = [
      ...[...src.matchAll(/href(?:=|:\s*)["'`](\/[^"'`]*)["'`]/g)].map((m) => m[1]),
      ...[...src.matchAll(/href=\{`(\/[^`]*)`\}/g)].map((m) => m[1]),
      ...[...src.matchAll(/router\.push\(\s*[`"'](\/[^`"']*)/g)].map((m) => m[1]),
    ];
    for (const r of rutas) {
      // Lo que se arma con variables se comprueba hasta la variable:
      // "/app/ofertas/${id}" → /app/ofertas/[id]; "/app/buscar${query}" → /app/buscar.
      const antes = r.includes("${") ? r.slice(0, r.indexOf("${")) : r;
      const fija = r.includes("${") && antes.endsWith("/") ? antes + "x" : antes;
      if (!existePagina(fija)) rotos.push(`${r} (en ${f})`);
    }
  }
  if (rotos.length) console.log("     ↳ " + [...new Set(rotos)].join(" · "));
  return rotos.length === 0;
});
test("diseño de neón: las seis secciones del menú y todo lo de «Más» existen", () => {
  const nav = leerFuente("components/AppNavWrapper.tsx");
  const bloque = (nombre) => nav.slice(nav.indexOf(`const ${nombre}`), nav.indexOf("];", nav.indexOf(`const ${nombre}`)));
  const secciones = [...bloque("SECCIONES").matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  const mas = [...bloque("MAS").matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  const esperadas = ["/app/bienvenida", "/app/explorar", "/app/curriculum", "/app/pipeline", "/app/envios", "/app/entrevistas"];
  const faltan = [...secciones, ...mas].filter((r) => !existePagina(r));
  if (faltan.length) console.log("     ↳ no existen: " + faltan.join(", "));
  return JSON.stringify(secciones) === JSON.stringify(esperadas) && mas.includes("/app/gusi") && mas.length >= 10 && faltan.length === 0
    && nav.includes('aria-label="Más"') === false && nav.includes(">Más<") && nav.includes("SIN_BARRA_ABAJO");
});
test("diseño de neón: ninguna pantalla nueva enseña las cifras inventadas del boceto", () => {
  const prohibidas = ["68 %", "68%", "+12 %", "+12%", "42 %", "3,8 días", "48 % mejor", "+32 %", "Empresas top", "Nuevas tendencias",
    "21.800", "Tasa de respuesta", "Tiempo medio de respuesta", "Sectores con más futuro", "Postula a más", "Campañas inteligentes", "Busca y Curra"];
  const malas = [];
  for (const f of PANTALLAS_NEON) {
    // Sin los comentarios: ahí se explica qué traía el boceto y por qué no está.
    const src = leerFuente(f).replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
    for (const p of prohibidas) if (src.includes(p)) malas.push(`«${p}» en ${f}`);
    // Una cifra grande nunca lleva un número escrito a mano: sale de los datos.
    if (/<CifraGrande[^>]*valor=\{\d/.test(src)) malas.push(`cifra escrita a mano en ${f}`);
  }
  if (malas.length) console.log("     ↳ " + malas.join(" · "));
  return malas.length === 0;
});
test("diseño de neón: «visto» no se da por seguro y la barra de abajo no tapa nada", () => {
  const css = leerFuente("app/globals.css");
  const checks = {
    // 8 nov 2026: Michel quiere la etiqueta de siempre ("Visto"), no "Quizá
    // visto"; lo que se protege es que al lado se explique que es orientativo.
    "envíos: «Visto» con su ⓘ que dice que es orientativo": leerFuente("app/app/envios/page.tsx").includes('visto: "Visto"')
      && leerFuente("app/app/envios/page.tsx").includes("algunos lo hacen solos y otros lo bloquean, así que es orientativo")
      && (leerFuente("app/app/envios/page.tsx").match(/<InfoTooltip text=\{EXPLICACION_VISTO\}/g) || []).length >= 2,
    "pipeline: «Visto por empresa» con la misma explicación": /label: "Visto por empresa"[^\n]*así que es orientativo/.test(leerFuente("app/app/pipeline/page.tsx"))
      && !/Quizá vist/.test(leerFuente("app/app/pipeline/page.tsx") + leerFuente("app/app/envios/page.tsx")),
    "hueco de la barra en el body": css.includes("--barra-inferior: calc(64px + env(safe-area-inset-bottom, 0px))") && css.includes("padding-bottom: var(--barra-inferior)"),
    "lo fijo abajo sube por encima": ["app/app/curriculum/Content.tsx", "app/app/au-pair/page.tsx", "app/app/buscar/page.tsx"].every((f) => leerFuente(f).includes("var(--barra-inferior)")),
    "el chat de Guzzi sin barra de abajo (tiene su caja de escribir)": /SIN_BARRA_ABAJO = \["\/app\/gusi"/.test(leerFuente("components/AppNavWrapper.tsx")),
    "botones de 44 px en la barra": leerFuente("components/AppNavWrapper.tsx").includes("w-11 h-11") && leerFuente("components/NotificationBell.tsx").includes("w-11 h-11"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});
test("diseño de neón: el fondo de oleaje es ligero, se para oculto y queda quieto con «reducir movimiento»", () => {
  const css = leerFuente("app/globals.css");
  const fondo = leerFuente("components/FondoOleaje.tsx");
  const keyframes = [...css.matchAll(/@keyframes oleaje-[a-z-]+ \{([\s\S]*?)\n\}/g)].map((m) => m[1]).join("\n");
  const checks = {
    "lo monta la navegación de /app": leerFuente("components/AppNavWrapper.tsx").includes("<FondoOleaje />"),
    "se para con la pestaña oculta": fondo.includes('"visibilitychange"') && fondo.includes("oleaje-quieto") && css.includes(".oleaje-quieto .fondo-oleaje *"),
    "quieto con reducir movimiento": /@media \(prefers-reduced-motion: reduce\) \{[\s\S]*?\.fondo-oleaje \*[\s\S]*?animation: none !important/.test(css),
    "solo se anima transform y opacity": keyframes.length > 0 && !/background|filter|mask|width|height|top:|left:/.test(keyframes),
    // Desde el 8 nov 2026 el fondo es un shader WebGL propio (Michel: "que se
    // vea de calidad"): se permite el canvas, pero sin librerías, a 30 fps como
    // mucho, a resolución reducida, y quieto con "reducir movimiento".
    "sin librerías y con el shader contenido": !/from ["'](three|framer-motion|pixi|ogl|regl|@react-three)/.test(fondo)
      && fondo.includes("const FPS_MAX = 30") && fondo.includes("PIXELES_MAX") && fondo.includes('"(prefers-reduced-motion: reduce)"')
      && fondo.includes('"webglcontextlost"') && css.includes('.fondo-oleaje[data-webgl="1"] > :not(.oleaje-lienzo) { display: none; }'),
    "las tarjetas no desenfocan lo de detrás (batería)": !/\.cristal \{[^}]*backdrop-filter/.test(css),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});
test("diseño de neón: logos solo con dominio comprobado, sueldos creíbles y Guzzi el de siempre", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-neon-entrada.ts", salida = ".sello-neon.cjs";
  try {
    writeFileSync(entrada, 'export { dominioDeLogo, inicialesDe } from "./lib/logo-empresa";\nexport { sueldoCreible } from "./lib/sueldo-visible";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const logo = leerFuente("components/neon/LogoEmpresa.tsx");
    const neon = leerFuente("components/neon/Neon.tsx");
    const checks = {
      "marcas por su nombre exacto": m.dominioDeLogo("Lidl Supermercados S.A.U.") === "lidl.es" && m.dominioDeLogo("Centros Comerciales Carrefour SA") === "carrefour.com",
      "nada de nombres parecidos": m.dominioDeLogo("Mango") === null && m.dominioDeLogo("HM Hospitales") === null && m.dominioDeLogo("Supermercados Hiber Sa") === null,
      "el correo solo si lleva el nombre de la empresa": m.dominioDeLogo("Bar Pepe", "info@bar-pepe.es") === "bar-pepe.es"
        && m.dominioDeLogo("Transportes García", "garcia@gmail.com") === null && m.dominioDeLogo("Hotel Sol", "rrhh@hotelsol.com") === null
        && m.dominioDeLogo("Panadería Soria", "empleo@adecco.es") === null,
      "y si no, iniciales": m.inicialesDe("Supermercados Hiber Sa") === "SH",
      "lo carga el navegador, perezoso y sin referer, con iniciales si falla": logo.includes('loading="lazy"') && logo.includes('referrerPolicy="no-referrer"')
        && logo.includes("naturalWidth >= 32") && logo.includes("onError") && !logo.includes('from "next/image"'),
      "un cajero a 90.000-140.000 no se enseña": m.sueldoCreible("90000 - 140000") === null && m.sueldoCreible("18.200 - 20.400") === "18.200-20.400 €"
        && m.sueldoCreible("1.350 € al mes") === "1.350 € al mes" && m.sueldoCreible("Ver en oferta") === null,
      "Inicio y las tarjetas de oferta lo usan": leerFuente("app/app/bienvenida/BienvenidaClient.tsx").includes("sueldoCreible(oferta.salario)")
        && leerFuente("components/JobCard.tsx").includes("sueldoAdzunaImposible"),
      "Guzzi es la imagen de siempre (el icono de la app)": neon.includes('"/icon-512.png" : "/icon-192.png"') && leerFuente("components/AppNavWrapper.tsx").includes("<LogoGusano"),
      "la marca se escribe BuscayCurra": leerFuente("components/AppNavWrapper.tsx").includes(">Buscay</span><span className=\"texto-neon\">Curra<"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});
test("diseño de neón: se conserva lo que había (autorrellenos, envíos, pipeline y el chat con ?q=)", () => {
  const envios = leerFuente("app/app/envios/page.tsx");
  const pipe = leerFuente("app/app/pipeline/page.tsx");
  const inicio = leerFuente("app/app/bienvenida/BienvenidaClient.tsx");
  const explorar = leerFuente("app/app/explorar/page.tsx");
  const chat = leerFuente("components/GusiChat.tsx");
  const checks = {
    "autorrellenos de oficio y ciudad donde estaban y en Explorar": ["app/app/buscar/page.tsx", "app/app/perfil/page.tsx", "app/app/salarios/page.tsx", "app/auth/registro/page.tsx"]
      .every((f) => leerFuente(f).includes("useSugerencias(")) && (explorar.match(/useSugerencias\(/g) || []).length === 2 && explorar.includes("puestosDe(") && explorar.includes("ciudadesDe("),
    "envíos: cancelar, quitar, vaciar, filtros y detalle": envios.includes('"/api/cv-sender/cancel"') && envios.includes("body: JSON.stringify({ all: true })")
      // 21 nov 2026: el detalle es ahora la ficha de cada envío (/app/envios/[id]), con la carta y el CV.
      && envios.includes("FILTROS.map") && envios.includes("href={`/app/envios/${encodeURIComponent(envio.id)}`}")
      && leerFuente("app/app/envios/[id]/page.tsx").includes("envio.carta") && envios.includes("<UsageCounter compact />") && envios.includes("<MisAlertas />"),
    "envíos: el total es el de verdad, no los 20 últimos": envios.includes("resumen.totalEnviados"),
    "pipeline: arrastrar, mover, notas, apuntar a mano y filtros": pipe.includes("onDragStart") && pipe.includes("moverCandidatura(candidaturaEdit.id, c.id)")
      && pipe.includes("guardarNotas") && pipe.includes("crearCandidatura") && pipe.includes("setFiltroActivo(activo ? null : s.filtro)") && pipe.includes("setCelebracion(true)"),
    "inicio: primeros pasos, cifras, las dos formas, ofertas y atajos": inicio.includes("<PrimerDia />") && inicio.includes('fetch("/api/dashboard"')
      && inicio.includes('href="/app/buscar" className="boton-cristal') && inicio.includes("quickActions.length > 0 ? quickActions"),
    "el chat deja escrito lo de ?q= y no lo manda solo": chat.includes('params.get("q")') && chat.includes("setInput(q.slice(0, 500))") && !/params\.get\("q"\)[\s\S]{0,300}enviar\(q/.test(chat),
    "la cámara se ilumina con ?foto=1": chat.includes('params.get("foto") === "1"') && envios.includes('href="/app/gusi?foto=1"'),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// El menú de las tres rayas (y "Más" en el móvil) pasó a grupos con color el
// 7 nov 2026. Que ninguna entrada se quede fuera al agruparlas.
test("diseño de neón: el menú por grupos lleva todas las entradas, Admin, descargar y cerrar sesión", () => {
  const nav = leerFuente("components/AppNavWrapper.tsx");
  const bloque = (nombre) => nav.slice(nav.indexOf(`const ${nombre}`), nav.indexOf("];", nav.indexOf(`const ${nombre}`)));
  const todas = [...bloque("SECCIONES").matchAll(/href: "([^"]+)"/g), ...bloque("MAS").matchAll(/href: "([^"]+)"/g)].map((m) => m[1]);
  const grupos = bloque("GRUPOS_MENU");
  const fuera = todas.filter((h) => h !== "/app/bienvenida" && h !== "/app/gusi" && !grupos.includes(`"${h}"`));
  const checks = {
    [`entradas fuera de los grupos (${fuera.join(", ")})`]: fuera.length === 0,
    "Inicio y Guzzi arriba": nav.includes('<FilaMenu href="/app/bienvenida"') && nav.includes('<Link href="/app/gusi" onClick={() => setMobileOpen(false)}'),
    "los cuatro grupos con su color": ["Buscar", "Tu candidatura", "Formación", "Cuenta"].every((g) => grupos.includes(`titulo: "${g}"`)),
    "Admin, descargar la app, región, idioma y cerrar sesión": nav.includes('href="/app/admin"') && nav.includes('href="/descargar"')
      && nav.includes('aria-label="País"') && nav.includes('aria-label="Idioma"') && nav.includes("cerrarSesion()"),
    "filas de 48 px con el icono en su círculo": nav.includes("min-h-[48px]") && nav.includes("<NavIcon name={icon} size={16} activo={activo} enCirculo />"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// ── LOGOS DE EMPRESA: CIENTOS DE MARCAS, CADA UNA CON SU DOMINIO (8-12 nov) ──
// Michel: "faltan muchos, por ejemplo BM". La lista grande (lib/logo-empresa-marcas.ts)
// salió de las empresas con más ofertas por país, con el dominio y el icono
// comprobados uno a uno. Aquí: casos reales de España, México y Colombia, que un
// portal no lleva logo de marca y que un nombre parecido no coge el de otra.
test("logos de empresa: BM, Mercadona, Lidl, Carrefour, México y Colombia; ni portales ni parecidos", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-logos-entrada.ts", salida = ".sello-logos.cjs";
  try {
    writeFileSync(entrada, 'export { dominioDeLogo } from "./lib/logo-empresa";\nexport { MARCAS_CONOCIDAS } from "./lib/logo-empresa-marcas";\nexport { esNombreDePortal } from "./lib/job-search/portales-empleo";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const d = m.dominioDeLogo;
    const nombres = m.MARCAS_CONOCIDAS.flatMap(([, n]) => n);
    const checks = {
      "BM Supermercados (el logo amarillo del carrito, el de 2023)": d("BM Supermercados") === "bmsupermercados.es" && d("Bm Supermercados S.A.") === "bmsupermercados.es",
      "Mercadona, Lidl y Carrefour": d("MERCADONA S.A.") === "mercadona.es" && d("Lidl España") === "lidl.es" && d("Carrefour Express") === "carrefour.com",
      "México: Coppel S.A. de C.V. y Megacable": d("Coppel S.A. de C.V.") === "coppel.com" && d("Megacable") === "megacable.com.mx",
      "Colombia: Alkosto y Bancolombia": d("Alkosto") === "alkosto.com" && d("Bancolombia S.A.") === "www.bancolombia.com",
      "el país detrás no lo rompe (Santander México, Indra Group)": d("Santander México") === "santander.com.mx" && d("Indra Group") === "indracompany.com",
      "un portal o una agencia de muchos puestos no lleva logo de marca": d("Domestiko.com", "ofertas@domestiko.com") === null && d("Superprof") === null && d("Jobgether") === null,
      "ni con un correo de portal": d("Cuidados Ana", "ana@cuidadosana.jobgether.com") === null,
      "un nombre parecido no coge el logo de otra": d("BM Vagas") === null && d("BM Abogados") === null && d("Coppelia") === null
        && d("Mercadona Bar") === null && d("Supermercados Hiber") === null && d("Mango") === null && d("HM Hospitales") === null,
      "la lista es grande, sin portales y con dominios válidos": m.MARCAS_CONOCIDAS.length >= 300
        && !nombres.some((n) => m.esNombreDePortal(n))
        && m.MARCAS_CONOCIDAS.every(([dom]) => /^[a-z0-9.-]+\.[a-z]{2,}$/.test(dom)),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── EL BUSCADOR NO SE SALE DE LA PANTALLA; NADA GRIS AL DESLIZAR (13 nov 2026) ─
//
// Michel: "pongo Madrid y sale como en grande; hay descontroles en el buscador"
// y "al deslizar hacia abajo se queda la parte de abajo gris y se sale la
// aplicación". Medido con Playwright: la lista de resultados (grid sin columnas)
// se estiraba a 472 px en un móvil de 390 por un correo/enlace largo de una
// tarjeta; la página se movía de lado y desaparecían la campana y la barra de
// abajo. Y el "gris" era el fondo #0f1117 de html/body/app nativa asomando.
test("el buscador cabe en el móvil: una columna que no se estira y tarjetas que parten lo largo", () => {
  const buscar = leerFuente("app/app/buscar/page.tsx");
  const card = leerFuente("components/JobCard.tsx");
  return (buscar.match(/className="grid grid-cols-1 sm:grid-cols-2 gap-3"/g) || []).length === 3
    && !buscar.includes('className="grid sm:grid-cols-2 gap-3"')
    && card.includes("min-w-0 [overflow-wrap:anywhere]")
    && card.includes("[@media(hover:hover)]:hover:scale-[1.01]") && !/ hover:scale-\[1\.01\]/.test(card);
});
test("buscando solo una ciudad no sale '0 %' en todas las ofertas", () => {
  const buscar = leerFuente("app/app/buscar/page.tsx");
  return buscar.includes("function calcularMatch(titulo: string, descripcion?: string): number | undefined")
    && buscar.includes("if (kw.length === 0) return undefined;");
});
test("al deslizar no asoma gris ni la página se mueve de lado (web y app nativa)", () => {
  const css = leerFuente("app/globals.css");
  const cap = leerFuente("capacitor.config.ts");
  return css.includes("html:has(> body.con-oleaje), body.con-oleaje {\n  background: #06090b;\n  overflow-x: clip;".replace(/\n/g, css.includes("\r\n") ? "\r\n" : "\n"))
    && css.includes("html:has(> body.con-oleaje) { overscroll-behavior-y: none; }")
    && css.includes("height: 100lvh;")
    && !cap.includes('"#0f1117"') && (cap.match(/backgroundColor: "#06090b"/g) || []).length === 3;
});
test("las ofertas de portales (Superprof, Cronoshare...) se leen en nuestra ficha, no se sale desde la lista", () => {
  const card = leerFuente("components/JobCard.tsx");
  return card.includes("const enNuestraFicha = portal && !oficial && !esSintetica;")
    && card.includes("{enNuestraFicha ? (") && card.includes("Ver la oferta completa")
    && card.includes("{enNuestraFicha ? null : aWeb && url ? (");
});

// ── DOMESTIKO RECIBE EL CV, DIRIGIDO AL PUESTO; SIN NOMBRE DE ADZUNA (13 nov 2026) ─
//
// Michel: "no pongas el nombre de Adzuna; no me abras eso directo; cuando
// mandes el currículum, aunque sea de Domestiko, que tiene muchísimos puestos
// porque es una agencia, que vaya dirigido a ese puesto". Domestiko tiene UNA
// dirección (jobs@domestiko.com) para 12.299 ofertas: con el freno de 15 días
// por dirección, un envío habría "tachado" todas las demás.
test("a una agencia (Domestiko) el CV va dirigido al puesto, con freno por puesto y tope diario", () => {
  const tracker = leerFuente("lib/cv-sender/tracker.ts");
  const sched = leerFuente("lib/cv-sender/scheduler.ts");
  const marca = leerFuente("lib/cv-sender/marca-envio.ts");
  const ruta = leerFuente("app/api/cv-sender/send/route.ts");
  const worker = leerFuente("lib/cv-sender/worker.ts");
  return tracker.includes('if (agencia && puesto) consulta = consulta.eq("job_title", puesto);')
    && tracker.includes("(count ?? 0) >= TOPE_DIARIO_AGENCIA) return false;")
    && sched.includes("canSendToCompany(userId, companyData.email, 15, companyData.jobTitle)")
    && sched.includes("canSendToCompany(userId, company.email, 15, company.jobTitle)")
    && ruta.includes("canSendToCompany(opts.userId, oferta.emailEmpresa, 15, oferta.titulo)")
    && marca.includes("if (esAgenciaPorPuesto(correo)) return null;")
    && leerFuente("components/JobCard.tsx").includes("jobTitle: titulo,")
    && worker.includes("`Candidatura para ${jobTitle} — ${nombre}`");
});
test("en pantalla no aparece el nombre de Adzuna (tarjeta, ficha, Inicio, página pública)", () =>
  ["components/JobCard.tsx", "app/app/ofertas/[id]/OfertaDetalleClient.tsx", "app/app/bienvenida/BienvenidaClient.tsx", "app/empleo/oferta/[id]/page.tsx"]
    .every((f) => !/"Adzuna"|Adzuna UK|fuenteVisible|formatSource|nombreFuente/.test(leerFuente(f))));

// ── ALOJAMIENTO Y AU PAIR: SOLO ENLACES COMPROBADOS (13 nov 2026) ─────────────
//
// Michel: "todo el tema de alojamiento son páginas malas y no verificadas".
// Comprobadas una a una: había una web de casinos (immonet.at), un dominio en
// venta (gumtree.co.nz), dominios inexistentes, una "WG de Viena" que era de
// Kaiserslautern, Mercado Libre pidiendo iniciar sesión y unas 50 páginas 404
// (las de país de AuPairWorld y AuPair.com). El comprobador queda en
// scripts/verificar-enlaces-alojamiento.mjs (179 enlaces, 0 a revisar).
test("alojamiento y au pair: fuera las webs muertas, en venta, de casinos o con muro de sesión", () => {
  const pp = leerFuente("lib/primeros-pasos.ts");
  const fuera = ["immonet.at", "gumtree.co.nz", "boligertilleje.dk", "helvetiaupair.ch", "familles.com", "gastouderbureau.nl",
    "wohnungsboerse.net", "mercadolibre.com", "facebook.com/marketplace", "//www.flatmates.co.nz", "spotahome.com/s/canada",
    "wg-gesucht.de/wg-zimmer-in-Wien.67.", "properati.com.ec", "booking.com/searchresults"];
  return fuera.every((d) => !pp.includes(d))
    && !/aupairworld\.com\/en\/au-pair\//.test(pp) && !/aupair\.com\/en\/au-pair\//.test(pp)
    && !/housinganywhere\.com\/(Denmark|Sweden|Finland)"/.test(pp)
    && pp.includes('export const ENLACES_COMPROBADOS_EL = "13 nov 2026";')
    && leerFuente("scripts/verificar-enlaces-alojamiento.mjs").includes('plataformas("auPair")');
});
test("donde se enseña alojamiento, va el aviso contra estafas", () =>
  ["components/AlojamientoOferta.tsx", "app/app/emigrar/page.tsx", "app/trabajar-en/[pais]/page.tsx"]
    .every((f) => leerFuente(f).includes("{AVISO_ALOJAMIENTO}")));

// ── LO QUE PARECE PULSABLE SE PULSA, Y RESPONDE AL DEDO (12 nov 2026) ────────
//
// Michel: "parece que tengo que pincharle aqui, y no da, no abre ni nada", y
// "Cerrar sesion se me queda a mitad". Auditado con Playwright en 20 pantallas:
// el menu acababa DETRAS de la barra de abajo; las tarjetas solo reaccionaban
// al raton (:hover); ~80 botones median menos de 32 px; y habia tarjetas
// iguales que las que se pulsan sin nada detras (los seis pasos de
// Automatizaciones, sus cifras, las filas de "Lo ultimo").
test("lo que parece pulsable se pulsa: menu entero, respuesta al tocar, zona tactil y tarjetas con destino", () => {
  const css = leerFuente("app/globals.css");
  const neon = leerFuente("components/neon/Neon.tsx");
  const envios = leerFuente("app/app/envios/page.tsx");
  const pasos = envios.slice(envios.indexOf("const PASOS"), envios.indexOf("];", envios.indexOf("const PASOS")));
  const filasPasos = pasos.split("\n").filter(l => l.includes("{ Icono:") && l.includes('titulo: "'));
  return css.includes("max-height: calc(100dvh - 72px - var(--barra-inferior, 0px));")
    && css.includes(".cristal-enlace:active {") && css.includes("@media (pointer: coarse)")
    && css.includes("clip-path: polygon(evenodd,") && css.includes(".menu-movil::after {")
    && neon.includes("const pulsable = !!(href || onClick);") && neon.includes('className="sm:hidden absolute top-2 right-2 opacity-60"')
    && filasPasos.length === 6 && filasPasos.every(l => /href: "\/app\//.test(l) || /filtro: "/.test(l))
    && envios.includes('onClick={() => verEnLista("pendiente")}') && envios.includes('id="lista-envios"')
    && leerFuente("app/app/bienvenida/BienvenidaClient.tsx").includes('<Link href="/app/envios" className="fila-pulsable')
    && leerFuente("components/cursos/ListaCursos.tsx").includes("<CabeceraPantalla");
});

// ── INICIO NO ESPERA A CONTAR 3,7 MILLONES DE OFERTAS (12 nov 2026) ──────────
//
// /api/dashboard contaba en cada apertura las ofertas nuevas de hoy (17,5 s en
// frio) y la pantalla de Inicio no salia hasta acabar. Ahora la cifra se guarda
// en Redis (fresca 15 min; si es vieja se da al momento y se recuenta detras)
// y las recomendaciones de cada persona se guardan 20 min.
test("Inicio no cuenta las ofertas de hoy en cada apertura y guarda las recomendaciones", () => {
  const d = leerFuente("app/api/dashboard/route.ts");
  const h = leerFuente("lib/metricas/ofertas-nuevas-hoy.ts");
  return !d.includes('COUNT(*)::int AS count FROM "JobListing"') && d.includes("ofertasNuevasHoy(),")
    && d.includes("cacheSet(claveParaTi, ofertasRecomendadas, 20 * 60)")
    && h.includes("ofertas-nuevas-hoy:fresco:") && h.includes("contar(dia).catch(() => {});")
    && h.includes("SET LOCAL statement_timeout");
});

// ── LA FICHA PUBLICA DE OFERTA: EL BOTON A LA VISTA Y LAS VISITAS CONTADAS (12 nov)
//
// Nueve de cada diez altas entran por /empleo/oferta/[id], pero el boton de
// registrarse estaba al final, debajo de toda la descripcion, y las visitas no
// se contaban. Ahora va arriba y fijo abajo en el movil; a un portal (Domestiko)
// no se le promete mandar el CV; y cada vista y clic suma en Redis sin datos.
test("la ficha publica pone el boton arriba y fijo en el movil, y cuenta visitas y clics", () => {
  const f = leerFuente("app/empleo/oferta/[id]/page.tsx");
  const r = leerFuente("app/api/metricas/visita-ficha/route.ts");
  const arriba = f.indexOf("{conBoton && (") > 0 && f.indexOf("{conBoton && (") < f.indexOf("{row.description && (");
  return arriba
    && f.includes('<div className="sm:hidden fixed bottom-0 inset-x-0 z-40')
    && (f.match(/data-medir="clic"/g) || []).length >= 3
    && f.includes("<MedirFicha />")
    && f.includes('dePortal ? "Prepara tu CV y apúntate a esta oferta"')
    && !f.includes("Envía tu CV automáticamente")
    && r.includes("ROBOT.test(") && r.includes("x-admin-secret");
});

// ── QUIEN VIENE DE LA APP NO SE QUEDA ATRAPADO NI VE "NO HAY OFERTAS" (7 nov) ─
//
// Michel abrio una oferta, pulso "Donde sacarlo" (el curso que le falta) y
// acabo en /cursos/... con "Empezar gratis" y sin el menu de la app. Y
// buscando en Colombia vio "no hay ofertas": la pantalla cortaba a los 15 s,
// justo cuando la base se corta y la API iba a contestar con un aviso.
test("con sesion la cabecera publica lleva de vuelta a la app, y una busqueda lenta no se disfraza de 'no hay ofertas'", () => {
  const h = leerFuente("components/PublicHeader.tsx");
  const b = leerFuente("app/app/buscar/page.tsx");
  return h.includes("getSupabaseBrowser().auth.getSession()")
    && (h.match(/conSesion \?/g) || []).length >= 3
    && h.includes("Volver a la app") && h.includes("window.history.back()")
    && b.includes("AbortSignal.timeout(25000)") && !b.includes("AbortSignal.timeout(15000)")
    && b.includes("La búsqueda ha tardado demasiado");
});

// Y los enlaces a un curso desde dentro de la app van a la ficha de la app
// (/app/formacion/...), no a la publica: la ficha de oferta, Guzzi y los avisos
// de cursos del perfil sacaban a la web publica.
// ── SE ENTRA SIN CONFIRMAR EL CORREO; PARA HACER ALGO HAY QUE VERIFICARLO (7 nov)
//
// 93 de 451 cuentas no confirmaban y se quedaban fuera. Michel: "Vamos a
// dejarles entrar y que luego confirmen el correo, pero cuando quieran hacer
// algo les pediremos la confirmación. Que no haya ningún escape." Con "Confirm
// email" apagado, Supabase pone email_confirmed_at al crear la cuenta, así que
// lo que vale es lib/auth/correo-verificado.ts. Con el código de verdad.
test("correo verificado: el auto-confirm no vale; confirmar antes del cambio o nuestra marca, sí; y el reenvío tiene tope", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-correo-verificado-entrada.ts", salida = ".sello-correo-verificado.cjs";
  try {
    writeFileSync(entrada, 'export * from "./lib/auth/correo-verificado";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const corte = m.CORTE_CONFIRMACION;
    const iso = (t) => new Date(t).toISOString();
    const despues = corte + 5 * 86400000;
    const autoConfirm = { created_at: iso(despues), email_confirmed_at: iso(despues + 4), app_metadata: {} };
    const casos = [
      ["auto-confirm (Supabase la da por confirmada al crearla)", m.correoVerificado(autoConfirm), false],
      ["auto-confirm no cuenta como enlace pulsado", m.confirmoConEnlace(autoConfirm), false],
      ["confirmado de verdad antes del cambio", m.correoVerificado({ created_at: "2026-10-01T10:00:00Z", email_confirmed_at: "2026-10-01T10:02:00Z" }), true],
      ["cuenta creada ya confirmada por nosotros antes del cambio (revisión de Apple)", m.correoVerificado({ created_at: "2026-07-01T10:00:00Z", email_confirmed_at: "2026-07-01T10:00:00Z" }), true],
      ["marca propia, aunque Supabase la diera por confirmada al crearla", m.correoVerificado({ ...autoConfirm, app_metadata: { correo_verificado_en: iso(despues + 90000) } }), true],
      ["la marca dice desde cuándo", m.correoVerificadoEn({ ...autoConfirm, app_metadata: { correo_verificado_en: "2026-11-12T09:00:00Z" } }), "2026-11-12T09:00:00Z"],
      ["sin nada", m.correoVerificado({ created_at: iso(despues), email_confirmed_at: null, app_metadata: {} }), false],
      ["sin cuenta", m.correoVerificado(null), false],
      // GoTrue, con auto-confirm, confirma una cuenta antigua sin confirmar a quien
      // se registra otra vez con ese correo, sin pedir la contraseña: días después
      // del alta. Eso no puede contar como correo verificado.
      ["confirmación de Supabase tras el cambio (registro repetido): no vale", m.correoVerificado({ created_at: "2026-10-20T10:00:00Z", email_confirmed_at: iso(despues), app_metadata: {} }), false],
      ["…aunque sí parece un enlace pulsado (no se le dice 'no confirmaste')", m.confirmoConEnlace({ created_at: "2026-10-20T10:00:00Z", email_confirmed_at: iso(despues) }), true],
      ["reenvío: el primero sale", m.motivoParaNoMandar([], despues), null],
      ["reenvío: como mucho uno por minuto", m.motivoParaNoMandar([iso(despues - 30000)], despues), "espera"],
      ["reenvío: pasado el minuto, sí", m.motivoParaNoMandar([iso(despues - 61000)], despues), null],
      ["reenvío: cinco al día y no más", m.motivoParaNoMandar([1, 2, 3, 4, 5].map((h) => iso(despues - h * 3600000)), despues), "tope_dia"],
      ["reenvío: los de ayer no cuentan", m.enviosDelDia([iso(despues - 25 * 3600000), iso(despues - 3600000), 7, null], despues).length, 1],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, debería ${quiere}`).join(" · "));
    // Y en UN solo sitio: nadie más decide con email_confirmed_at (sin contar comentarios).
    const fuera = [];
    for (const raiz of ["app", "lib", "components"]) {
      for (const rel of readdirSync(raiz, { recursive: true })) {
        const f = raiz + "/" + String(rel).split("\\").join("/");
        if (!/\.(ts|tsx)$/.test(f) || f === "lib/auth/correo-verificado.ts" || f === "lib/auth-server.ts") continue;
        const codigo = leerFuente(f).split("\n").filter((l) => !/^\s*(\*|\/\/|\/\*)/.test(l)).join("\n");
        if (codigo.includes("email_confirmed_at")) fuera.push(f);
      }
    }
    if (fuera.length) console.log("      deciden con email_confirmed_at fuera de lib/auth/correo-verificado.ts: " + fuera.join(", "));
    return mal.length === 0 && fuera.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// La comprobación del servidor, compilada y con un Supabase de mentira (en otro
// proceso, para no tocar el fetch de las demás pruebas): 403 confirma_correo a
// quien tiene sesión y no ha verificado, también si manda el token sin
// "Bearer " (hay rutas que lo leen con replace o slice(7)); nada a quien no
// tiene sesión (cada ruta da su 401); y mientras "Confirm email" siga
// activado, quien confirmó con el enlace de Supabase sigue igual y se le marca.
test("la comprobación del servidor da 403 confirma_correo a quien no ha verificado, y antes del cambio todo sigue igual", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync, copyFileSync } = await import("node:fs");
  const entrada = ".sello-guarda-entrada.ts", salida = ".sello-guarda.cjs", salida2 = ".sello-guarda-2.cjs", prueba = ".sello-guarda-prueba.cjs";
  try {
    writeFileSync(entrada, 'export { correoSinVerificar } from "./lib/auth-server";\nexport { CORTE_CONFIRMACION } from "./lib/auth/correo-verificado";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    copyFileSync(salida, salida2);
    writeFileSync(prueba, `
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://sello.invalid";
process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = "anon-del-sello";
process.env.SUPABASE_SERVICE_ROLE_KEY = "servicio-del-sello";
const iso = (t) => new Date(t).toISOString();
const ahora = Date.now();
const cuentas = {
  auto: { id: "0a0a0a0a-1111-4111-8111-000000000001", email: "auto@example.com", created_at: iso(ahora - 60000), email_confirmed_at: iso(ahora - 59996), app_metadata: {} },
  marca: { id: "0a0a0a0a-1111-4111-8111-000000000002", email: "marca@example.com", created_at: iso(ahora - 60000), email_confirmed_at: iso(ahora - 59996), app_metadata: { correo_verificado_en: iso(ahora - 1000) } },
  antigua: { id: "0a0a0a0a-1111-4111-8111-000000000003", email: "antigua@example.com", created_at: "2026-09-01T10:00:00Z", email_confirmed_at: "2026-09-01T10:02:00Z", app_metadata: {} },
  enlace: { id: "0a0a0a0a-1111-4111-8111-000000000004", email: "enlace@example.com", created_at: iso(ahora - 180000), email_confirmed_at: iso(ahora - 60000), app_metadata: {} },
};
let autoconfirm = true;
const escritas = [];
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  const h = new Headers(init.headers || {});
  const json = (d, status = 200) => new Response(JSON.stringify(d), { status, headers: { "Content-Type": "application/json" } });
  if (url.endsWith("/auth/v1/settings")) return json({ mailer_autoconfirm: autoconfirm });
  if (url.endsWith("/auth/v1/user")) {
    const c = cuentas[(h.get("authorization") || "").replace("Bearer ", "")];
    return c ? json(c) : json({ msg: "invalid JWT" }, 401);
  }
  const admin = url.match(/\\/auth\\/v1\\/admin\\/users\\/([^/?]+)/);
  if (admin) {
    const c = Object.values(cuentas).find((x) => x.id === decodeURIComponent(admin[1]));
    if ((init.method || "GET") === "PUT") { escritas.push({ id: c.id, ...JSON.parse(init.body) }); return json(c); }
    return c ? json(c) : json({}, 404);
  }
  return json({ error: "no esperada: " + url }, 500);
};
const peticion = (cabeceras) => ({ cookies: { getAll: () => [] }, headers: new Headers(cabeceras) });
const resultado = async (g, cabeceras) => {
  const r = await g.correoSinVerificar(peticion(cabeceras));
  if (!r) return "pasa";
  const d = await r.json();
  return r.status + ":" + d.error + (d.mensaje ? "+mensaje" : "");
};
(async () => {
  const despues = require("./${salida}");
  const antes = require("./${salida2}");
  const out = {};
  // Después del cambio ("Confirm email" apagado).
  out.sinSesion = await resultado(despues, {});
  out.auto = await resultado(despues, { authorization: "Bearer auto" });
  out.autoSinBearer = await resultado(despues, { authorization: "auto" });
  out.marca = await resultado(despues, { authorization: "Bearer marca" });
  out.antigua = await resultado(despues, { authorization: "Bearer antigua" });
  out.enlaceDespues = await resultado(despues, { authorization: "Bearer enlace" });
  out.escritasDespues = escritas.length;
  // Antes del cambio: otra copia del módulo (lo que sabe del ajuste lo guarda un minuto).
  autoconfirm = false;
  out.enlaceAntes = await resultado(antes, { authorization: "Bearer enlace" });
  out.marcada = escritas.some((e) => e.id === cuentas.enlace.id && e.app_metadata?.correo_verificado_en === cuentas.enlace.email_confirmed_at);
  out.autoAntes = await resultado(antes, { authorization: "Bearer auto" });
  console.log(JSON.stringify(out));
})().catch((e) => { console.log(JSON.stringify({ fallo: String(e && e.stack || e).slice(0, 300) })); });
`);
    const out = JSON.parse(execFileSync("node", [prueba], { stdio: "pipe" }).toString().trim().split("\n").pop());
    const quiere = {
      sinSesion: "pasa", auto: "403:confirma_correo+mensaje", autoSinBearer: "403:confirma_correo+mensaje", marca: "pasa", antigua: "pasa",
      enlaceDespues: "403:confirma_correo+mensaje", escritasDespues: 0, enlaceAntes: "pasa", marcada: true, autoAntes: "403:confirma_correo+mensaje",
    };
    const mal = Object.entries(quiere).filter(([k, v]) => out[k] !== v);
    if (mal.length) console.log("      " + mal.map(([k, v]) => `${k}: da ${out[k]}, debería ${v}`).join(" · ") + (out.fallo ? " · " + out.fallo : ""));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar o ejecutar: ${e.message?.slice(0, 120)}`);
    return false;
  } finally {
    for (const f of [entrada, salida, salida2, prueba]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// NINGUNA RUTA QUE HACE ALGO SE ESCAPA. Se recorre app/api/** y cada manejador
// (GET, POST, PUT, PATCH, DELETE) que no esté en esta lista CERRADA tiene que
// empezar por la comprobación del correo verificado, antes de esperar a nada:
//   const sinVerificar = await correoSinVerificar(req);
//   if (sinVerificar) return sinVerificar;
// Una ruta nueva que escriba, gaste IA o mande correos falla aquí hasta que la
// lleve. Para meter una en la lista hay que decir por qué no es una acción.
const RUTAS_SIN_CORREO_VERIFICADO = {
  // ── LECTURA: mirar sí. Buscar ofertas, la ficha, salarios, cursos, países,
  //    explorar negocios y ETT (Places es de pago, pero es mirar; lo que manda
  //    el CV es cv-sender), y ver lo propio (CV, cartas, envíos, listas).
  lectura: [
    "au-pair/agencias GET", "au-pair/ofertas GET", "au-pair/profile GET",
    "company/extract POST", "company/foto GET",
    "cursos/aviso GET", "cursos/carnes GET", "cursos/plazas GET", "cursos/progreso GET", "cursos/sugerencias GET",
    "cursos/ir GET", // lleva al curso y suma un clic sin datos de la persona
    "consultas GET", // la lista oficial de organismos y las consultas que ha mandado él; mandar (POST) sí lo exige
    "metricas/visita-ficha POST", "metricas/visita-ficha GET", // suma 1 vista o clic de la ficha pública, sin datos de la persona (GET, con x-admin-secret)
    "cv-cartas GET", "cv-sender/envios-hoy GET", "cv-sender/status GET",
    "cv/descargar GET", "cv/lista GET", "cv/lista POST" /* leer un CV por id */, "cv/obtener GET",
    "cv/pdf-template GET", // baja el PDF ya hecho por su id; hacerlo (POST) es acción
    "empresas/alta GET", "perfil/puntuacion GET", // cómo va el alta de su empresa y su propia puntuación (21 nov 2026)
    "empresas/oferta-guzzi GET", // solo dice si le sale el redactor de ofertas del piloto; redactar (POST) sí lo exige (17 dic 2026)
    "empresas/voz/sesion GET", // solo dice si le sale hablar con Guzzi; el pase (POST) sí lo exige (17 dic 2026)
    "gusi/llamada GET", // solo dice si le sale llamar a Guzzi y cuántos minutos le quedan; el pase (POST) sí lo exige (18 dic 2026)
    "gusi/novedades GET", // las ofertas de sus alertas que aún no ha visto, para que Guzzi se las enseñe; marcarlas (PATCH notifications) va aparte (19 dic 2026)
    "cv-sender/envio GET", // ver uno de sus envíos, con la carta y el CV (21 nov 2026)
    "dashboard GET", "empresas/zona GET", "empresas/zona POST", "entrevistas/empresa GET", "entrevistas/sector GET", "ett/search POST",
    "gusi/conversations/[id] GET", "gusi/conversations GET", "gusi/cv GET",
    "jobs/alertas GET", "jobs/by-ids GET", "jobs/comprobar GET", "jobs/count GET", "jobs/detail GET", "jobs/guardar GET", "jobs/jooble POST", "jobs/search GET",
    "notifications GET", "ofertas/[id] GET", "ofertas/para-ti GET", "ofertas/resumen GET", "onboarding/estado GET", "paises/stats GET", "ping GET",
    "referencias GET", "reviews GET", "salarios/calculadora GET", "salarios GET", "usage GET", "user/stats GET",
    // Estado público de los barridos (sin datos de nadie); lanzarlos (POST) va con x-sync-secret.
    "jobs/sync-adzuna-barrido GET", "jobs/sync-adzuna-global GET", "jobs/sync-arbeitnow GET", "jobs/sync-arbeitsagentur GET", "jobs/sync-batch GET",
    "jobs/sync-careerjet-barrido GET", "jobs/sync-careerjet-global GET", "jobs/sync-childcare GET", "jobs/sync-eures GET", "jobs/sync-france-travail GET",
  ],
  // ── Lo mínimo para verificar el correo, recuperar la contraseña y registrarse.
  verificar: ["auth/confirmar GET", "auth/verificar-correo GET", "auth/verificar-correo POST", "auth/recuperar POST", "auth/registro-cortado POST"],
  // ── Enlaces firmados de los correos, sin sesión: darse de baja y la firma de una referencia.
  enlaceFirmado: [
    "alertas/baja GET", "alertas/baja POST", "cursos/aviso/baja GET", "cursos/aviso/baja POST", "cursos/carnes/baja GET", "cursos/carnes/baja POST",
    "cursos/sugerencias/baja GET", "cursos/sugerencias/baja POST", "referencias/confirmar GET", "referencias/confirmar POST",
  ],
  // ── Irse nunca se bloquea: borrar la cuenta y gestionar o cancelar lo que ya se paga.
  irse: ["cuenta/borrar DELETE", "user/delete-account DELETE", "stripe/portal POST"],
  // ── El servidor: con x-sync-secret, x-admin-secret, la clave de alertas o la cuenta de administración.
  servidor: [
    "admin/centinela GET", "admin/contador GET", "admin/fix-profiles GET", "admin/health GET", "admin/metricas GET", "admin/resumen-diario POST",
    "admin/setup-notifications GET", "admin/setup-storage GET", "admin/stats GET", "agente/run POST",
    "admin/comprobar-buzones POST", // con x-sync-secret, para el cron del servidor (22 dic 2026)
    "admin/correo-vivo POST", // cada hora, con x-sync-secret: avisa sin correo si Resend no nos deja mandar (29 dic 2026)
    "admin/memoria GET", // la memoria del proceso, con x-admin-secret, para el vigilante del servidor (30 nov 2026)
    "admin/empresas GET", "admin/empresas POST", // el visto bueno a las empresas: ADMIN_EMAILS con el correo verificado o x-admin-secret
    "auth/bienvenidas-pendientes POST", "auth/recordar-confirmacion POST", "onboarding/recordatorios POST", "email/retention POST", "push/send-alerts GET",
    "marketing/semana-gratis POST", "marketing/fin-prueba POST", // correos de la semana gratis, con x-admin-secret (18 dic 2026)
    "cursos/alertas POST", "cursos/carnes/avisos POST", "cursos/plazas/sync POST", "cursos/sugerencias-cv POST",
    "jobs/bulk-index GET", "jobs/bulk-index POST", "jobs/extract-emails GET", "jobs/extract-emails POST", "jobs/index GET", "jobs/index POST",
    "jobs/ingest-batch POST", "jobs/ingest-remote POST", "jobs/retirar-caducadas POST", "jobs/scrape-ats GET",
    "jobs/sync-adzuna-barrido POST", "jobs/sync-adzuna-global POST", "jobs/sync-arbeitnow POST", "jobs/sync-arbeitsagentur POST", "jobs/sync-batch POST",
    "jobs/sync-careerjet-barrido POST", "jobs/sync-careerjet-global POST", "jobs/sync-childcare POST", "jobs/sync-eu-apis GET", "jobs/sync-eu-apis POST",
    "jobs/sync-eures POST", "jobs/sync-france-travail POST", "jobs/sync-global-free GET", "jobs/sync-global-free POST", "jobs/sync-jooble-global POST",
    "jobs/sync-ofertas-publicas POST", "jobs/sync-remote GET", "jobs/sync-run POST", "jobs/sync-usajobs POST",
  ],
  // ── Avisos de fuera, con su firma (Stripe, RevenueCat, Resend, WhatsApp, el píxel de apertura).
  webhooks: ["stripe/webhook POST", "revenuecat/webhook POST", "cv-sender/entrega POST", "cv-sender/webhook POST", "cv-sender/webhook GET", "whatsapp/webhook GET", "whatsapp/webhook POST"],
};
test("ninguna ruta que escribe, gasta IA o manda correos se escapa sin el correo verificado", () => {
  const libres = new Set(Object.values(RUTAS_SIN_CORREO_VERIFICADO).flat());
  const vistas = new Set(), sinGuarda = [];
  let acciones = 0;
  for (const rel of readdirSync("app/api", { recursive: true })) {
    const f = "app/api/" + String(rel).split("\\").join("/");
    if (!f.endsWith("/route.ts")) continue;
    const ruta = f.slice("app/api/".length, -"/route.ts".length);
    const s = leerFuente(f);
    const importada = /import \{[^}]*\bcorreoSinVerificar\b[^}]*\} from "@\/lib\/auth-server";/.test(s);
    for (const m of s.matchAll(/export (?:async )?function (GET|POST|PUT|PATCH|DELETE)\b|export const (GET|POST|PUT|PATCH|DELETE)\b/g)) {
      const nombre = `${ruta} ${m[1] || m[2]}`;
      vistas.add(nombre);
      if (libres.has(nombre)) continue;
      acciones++;
      const sig = s.indexOf("export ", m.index + 10);
      const cuerpo = s.slice(m.index, sig < 0 ? s.length : sig);
      const guarda = /const (\w+) = await correoSinVerificar\(\w+\);\s*if \(\1\) return \1;/.exec(cuerpo);
      const otraEspera = cuerpo.search(/await (?!correoSinVerificar\()/);
      if (!m[1] || !importada || !guarda || (otraEspera >= 0 && otraEspera < guarda.index)) sinGuarda.push(nombre);
    }
  }
  const sobran = [...libres].filter((n) => !vistas.has(n));
  if (sinGuarda.length) console.log("      sin la comprobación al principio: " + sinGuarda.join(", "));
  if (sobran.length) console.log("      en la lista pero ya no existen: " + sobran.join(", "));
  return sinGuarda.length === 0 && sobran.length === 0 && acciones >= 70;
});

test("se entra sin confirmar: registro y enlace dejan dentro, la app lo explica sin tocar cada pantalla y los correos dicen 'usar'", () => {
  const reg = leerFuente("app/auth/registro/page.tsx");
  const conf = leerFuente("app/api/auth/confirmar/route.ts");
  const ver = leerFuente("app/api/auth/verificar-correo/route.ts");
  const aviso = leerFuente("components/ConfirmaCorreo.tsx");
  const smtp = leerFuente("lib/email/smtp-sender.ts");
  const verificar = smtp.slice(smtp.indexOf("export async function sendVerificarCorreoEmail"), smtp.indexOf("// ─── Te falta confirmar el correo"));
  const recordatorio = smtp.slice(smtp.indexOf("export async function sendConfirmarCorreoEmail"), smtp.indexOf("// ─── Bienvenida que llegó tarde"));
  const rec = leerFuente("app/api/auth/recordar-confirmacion/route.ts");
  const checks = {
    "con sesión, a la app y a lo que venía a ver; sin ella, a confirmar como siempre": /if \(data\?\.session\) \{[\s\S]{0,400}"\/api\/auth\/verificar-correo"[\s\S]{0,300}window\.location\.assign\(destinoCuenta \|\| "\/app\/bienvenida"\)/.test(reg)
      && reg.indexOf("if (data?.session)") < reg.indexOf("setRegistrado(true);") && reg.includes("Confirma tu correo"),
    "el freno de erratas va antes de crear la cuenta": reg.indexOf("sugerenciaCorreo(email)") < reg.indexOf("auth.signUp"),
    "el enlace firmado marca el correo, da la bienvenida y deja dentro": conf.includes("firmaConfirmarValida(userId")
      && conf.includes("correo_verificado_en: new Date().toISOString()") && conf.includes("await darBienvenida(userId)")
      && conf.indexOf("correo_verificado_en: new Date") < conf.indexOf("await darBienvenida(userId)")
      && conf.includes("if (await sesionDe(req, userId)) return aLaApp;") && conf.includes('generateLink({ type: "magiclink"'),
    "y ya verificado no es una llave para entrar": conf.includes("if (correoVerificado(cuenta)) return (await sesionDe(req, userId)) ? aLaApp : alLogin;"),
    "el reenvío va a la dirección de la cuenta y con tope": ver.includes("motivoParaNoMandar(envios, ahora)") && !ver.includes("req.json(")
      && ver.includes("email: cuenta.email") && ver.includes("verificacion_enviada: [...envios"),
    "la ventana sale sola con cualquier confirma_correo, desde el layout de /app": leerFuente("app/app/layout.tsx").includes("<ConfirmaCorreo />")
      && aviso.includes("window.fetch = escuchado") && aviso.includes("ERROR_CONFIRMA_CORREO") && aviso.includes("Confirma tu correo para usar todo BuscayCurra")
      && aviso.includes("Reenviar") && leerFuente("components/ConfirmaCorreoVentana.tsx").includes("Ya lo he confirmado"),
    "el de registrarse sale en el momento; los recordatorios esperan": !verificar.includes("puedeEsperar") && verificar.includes("params.enlace")
      && recordatorio.includes("puedeEsperar: true"),
    "los correos dicen 'para usar', no 'para entrar'": verificar.includes("para usar BuscayCurra") && recordatorio.includes("para usar BuscayCurra")
      && !recordatorio.includes("para entrar en BuscayCurra") && !recordatorio.includes("todavía no has podido entrar"),
    "recordar: solo a quien nunca confirmó, ni con nuestro enlace ni con el de Supabase": rec.includes("!correoVerificado(u) && !confirmoConEnlace(u)"),
    "la empresa también pide el correo verificado, aunque esté verificada": (() => {
      const c = leerFuente("lib/empresas/cuenta.ts");
      return c.indexOf("if (!u.confirmado) return null;") > 0 && c.indexOf("if (!u.confirmado) return null;") < c.indexOf("await alcanceDe(u.id)");
    })(),
    "el recorrido del centinela usa una cuenta marcada (si no, todo daría 403)": leerFuente("lib/centinela/recorrido.ts").includes("correo_verificado_en: new Date().toISOString()"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// ── SEGUNDO Y ULTIMO AVISO A QUIEN NO CONFIRMO EL CORREO, SIN ROMPER LO PROMETIDO (7 nov)
//
// 93 de 451 cuentas sin confirmar; quien confirma lo hace en 1-3 minutos y el
// primer aviso convencio a 4. El segundo sale a los 5 dias, pero el aviso que
// ya se mando decia "solo te escribimos esto una vez": a esas personas no se
// les escribe otra vez. Como mucho dos correos, y el segundo dice que es el ultimo.
test("aviso de confirmar el correo: como mucho dos, el segundo a los 5 dias y nunca a quien se le prometio uno", () => {
  const r = leerFuente("app/api/auth/recordar-confirmacion/route.ts");
  const smtp = leerFuente("lib/email/smtp-sender.ts");
  const correo = smtp.slice(smtp.indexOf("export async function sendConfirmarCorreoEmail"), smtp.indexOf("// ─── Bienvenida que llegó tarde"));
  return r.includes("u.app_metadata?.recordatorio_confirmar_version === 2 && !u.app_metadata?.recordatorio_confirmar_2_en")
    && r.includes(">= 5 * DIA") && r.includes("recordatorio_confirmar_version: 2 }")
    && r.includes("vez: 2,") && r.includes("recordatorio_confirmar_2_en: new Date")
    && r.indexOf("if (!salio) continue;", r.indexOf("vez: 2,")) < r.indexOf("recordatorio_confirmar_2_en: new Date")
    && !correo.includes("Solo te escribimos esto una vez")
    && correo.includes("Te lo recordaremos una sola vez más") && correo.includes("Es el último correo que te mandamos sobre esto")
    && correo.includes("puedeEsperar: true");
});

// Guzzi buscaba con una expresion por sinonimo, como el buscador: pasadas 32,
// PostgreSQL las recompila en cada fila ("camarero" tiene 44 y tardaba 52 s).
test("Guzzi busca el oficio con como mucho 16 expresiones, como el buscador", () => {
  const g = leerFuente("app/api/gusi/chat/route.ts");
  return g.includes("const synPatterns = expresionesDePalabraEntera(allSynonyms);")
    && !/allSynonyms\.map\(s =>\s*"\\\\m"/.test(g)
    && /export const MAX_EXPRESIONES_PUESTO = 16;/.test(leerFuente("lib/job-search/sinonimos-puesto.ts"));
});

test("los enlaces a cursos desde la app se quedan dentro de la app", () => {
  const ficheros = ["app/app/ofertas/[id]/OfertaDetalleClient.tsx", "lib/guzzi/consejo-encaje.ts", "components/MisAvisosCursos.tsx"];
  return ficheros.every(f => leerFuente(f).includes("/app/formacion/${") && !leerFuente(f).includes("/cursos/${"));
});

// ── COLOMBIA TAMBIEN SE BARRE DEPARTAMENTO A DEPARTAMENTO (7 nov 2026) ────────
//
// Con 13 lugares Colombia se quedaba en ~9.000 ofertas vivas de las 129.767
// que publica Careerjet (Antioquia sola 25.798). Hacen falta sus 32
// departamentos y los municipios con oferta propia.
test("Colombia se barre por Careerjet: pais, sus 32 departamentos y sus municipios", () => {
  const worker = leerFuente("lib/job-search/sync-worker.ts");
  const tabla = worker.slice(worker.indexOf("export const CAREERJET_BARRIDO"), worker.indexOf("export async function barrerCareerjet"));
  const m = tabla.match(/^  co: \{ locale: "es_CO", lugares: \[([^\]]*)\]/m);
  const lugares = m ? [...m[1].matchAll(/"([^"]+)"/g)].map(x => x[1]) : [];
  const departamentos = ["Antioquia", "Cundinamarca", "Valle del Cauca", "Atlantico", "Santander", "Bolivar", "Risaralda",
    "Caldas", "Tolima", "Norte de Santander", "Meta", "Boyaca", "Cordoba", "Cesar", "Magdalena", "Huila", "Narino", "Quindio",
    "Cauca", "Sucre", "La Guajira", "Casanare", "Choco", "Caqueta", "Arauca", "Putumayo", "San Andres", "Amazonas", "Guaviare",
    "Vichada", "Vaupes", "Guainia"];
  const faltan = departamentos.filter(d => !lugares.includes(d));
  if (faltan.length) console.log("      departamentos que faltan: " + faltan.join(", "));
  return lugares[0] === "Colombia" && faltan.length === 0
    && ["Bogota", "Medellin", "Envigado", "Soacha", "Zipaquira"].every(c => lugares.includes(c))
    && new Set(lugares).size === lugares.length
    && planBarridoCj.split(" ").includes("co");
});

// ── MEXICO ES UN PAIS DE LA APP, Y CIUDAD DE MEXICO UNA CIUDAD ─────────────────
//
// Al meter Mexico en lib/paises.ts, Guzzi reconoce "Mexico" como pais en lo que
// escribe la gente, y "camarero en Ciudad de Mexico" pasaba a buscar en todo el
// pais. Se comprueba con el codigo de verdad, compilado.
test('Mexico es un pais de la app y "Ciudad de Mexico" se busca como ciudad', async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-mexico-entrada.ts", salida = ".sello-mexico.cjs";
  try {
    writeFileSync(entrada, 'export { detectarPais } from "./lib/guzzi/paises-detect";\nexport { paisPorNombre } from "./lib/paises";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const casos = [
      [m.detectarPais("quiero trabajo en México")?.codigo, "mx"],
      [m.detectarPais("camarero en Ciudad de México"), null],
      [m.detectarPais("ofertas en el Estado de México"), null],
      [m.detectarPais("trabajo en Nuevo México"), null],
      [m.detectarPais("ofertas de trabajo en Irlanda")?.codigo, "ie"],
      [m.paisPorNombre("México"), "MX"],
      [m.paisPorNombre("Ciudad de México"), null],
    ];
    const mal = casos.filter(([dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([dio, quiere]) => `da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── COLOMBIA, PAÍS COMPLETO (5 nov 2026) ──────────────────────────────────────
//
// Lo mismo que se hizo con México y Brasil, con el código de verdad compilado:
// país, requisitos, primeros pasos, CV, la vía Mercosur y andina (sin Chile ni
// Venezuela), la zona horaria y las palabras de allí ("aseo", "bodega").
test("Colombia es un pais completo: papeles, primeros pasos, CV, Mercosur y palabras de alli", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-colombia-entrada.ts", salida = ".sello-colombia.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { ESTILOS } from "./lib/cv/por-pais";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { expandirPuesto } from "./lib/job-search/sinonimos-puesto";',
      'export { paisDeZona } from "./lib/origen/donde-estoy";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const co = m.PAISES.CO;
    const pp = m.getPrimerosPasos("CO");
    const cv = (m.ESTILOS || []).find(e => e.codigo === "CO");
    const casos = [
      ["salario minimo 2026", co?.salarioMinimo, 1750905],
      ["slug", co?.slug, "colombia"],
      ["paisPorNombre", m.paisPorNombre("Colombia"), "CO"],
      ["Guzzi lo detecta", m.detectarPais("busco trabajo en Colombia")?.codigo, "co"],
      ["requisitos", m.requisitosDe("CO")?.codigo, "CO"],
      ["primeros pasos con cedula en 15 dias", pp?.papeleo.documentos.some(d => /cédula de extranjería/i.test(d.nombre) && /15 días/.test(d.tiempoObtener)), true],
      ["CV se llama hoja de vida", cv?.nombreLocal, "Hoja de vida"],
      ["Peru tiene via regional", m.movilidadDe("PE", "CO").regimen, "acuerdo_regional"],
      ["Argentina tiene via Mercosur", m.movilidadDe("AR", "CO").regimen, "acuerdo_regional"],
      ["Chile no (reciprocidad 2019)", m.movilidadDe("CL", "CO").regimen, "visado_general"],
      ["Venezuela no", m.movilidadDe("VE", "CO").regimen, "visado_general"],
      ["Espana no", m.movilidadDe("ES", "CO").regimen, "visado_general"],
      ["zona horaria de Bogota", m.paisDeZona("America/Bogota"), "CO"],
      ["limpieza encuentra aseo", m.expandirPuesto("limpieza").includes("auxiliar de aseo"), true],
      ["mozo NO es camarero", m.expandirPuesto("camarero").includes("mozo"), false],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── PERÚ, PAÍS COMPLETO (5 nov 2026) ─────────────────────────────────────────
//
// Igual que Colombia. Y lo que es solo de Perú: a quien viene de España no le
// cuenta el tope de extranjeros (D. Leg. 689, art. 3.c), Chile SÍ tiene la
// residencia Mercosur allí, y la Ley 31944 dice qué no se puede pedir.
test("Peru es un pais completo: papeles, Mercosur con Chile, Ley 31944 y Capacita-T", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-peru-entrada.ts", salida = ".sello-peru.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { ESTILOS } from "./lib/cv/por-pais";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { plataformasPorPais, servicioEmpleoDe } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const pe = m.PAISES.PE;
    const req = m.requisitosDe("PE");
    const cv = (m.ESTILOS || []).find(e => e.codigo === "PE");
    const casos = [
      ["remuneracion minima vital oct 2026", pe?.salarioMinimo, 1230],
      ["slug", pe?.slug, "peru"],
      ["paisPorNombre", m.paisPorNombre("Perú"), "PE"],
      ["Guzzi lo detecta", m.detectarPais("quiero trabajar en Perú")?.codigo, "pe"],
      ["Espana fuera del tope", (req?.siEresDeLaUE || []).some(t => /doble nacionalidad/.test(t)), true],
      ["primeros pasos: contrato aprobado", m.getPrimerosPasos("PE")?.papeleo.documentos.some(d => /Ministerio de Trabajo/.test(d.nombre)), true],
      ["CV con la Ley 31944", (cv?.noPongas || []).some(t => /31944/.test(t)), true],
      ["Chile SI tiene Mercosur en Peru", m.movilidadDe("CL", "PE").regimen, "acuerdo_regional"],
      ["Colombia via andina", m.movilidadDe("CO", "PE").titulo, "Tienes la vía andina y la del Mercosur"],
      ["Venezuela no", m.movilidadDe("VE", "PE").regimen, "visado_general"],
      ["Espana no", m.movilidadDe("ES", "PE").regimen, "visado_general"],
      ["Capacita-T en Peru", m.plataformasPorPais("PE").some(p => p.id === "capacita-t"), true],
      ["Capacita-T no en Chile", m.plataformasPorPais("CL").some(p => p.id === "capacita-t"), false],
      ["bolsa publica", m.servicioEmpleoDe("PE")?.nombre, "Empleos Perú"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    const og = leerFuente("app/trabajar-en/[pais]/page.tsx");
    return mal.length === 0 && og.includes("title: `Trabajar en ${pais.nombre} ${pais.bandera} — BuscayCurra`") && !og.includes("🇪🇺 — BuscayCurra");
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── CHILE, PAÍS COMPLETO (5 nov 2026) ────────────────────────────────────────
//
// Lo propio de Chile: la residencia se pide desde fuera, el Mercosur allí es
// solo para cinco países (ni Perú ni Colombia), la cédula va en 30 días, y el
// chile que se come no es el país.
test("Chile es un pais completo: Mercosur de cinco, cedula en 30 dias y el chile que se come", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-chile-entrada.ts", salida = ".sello-chile.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { ESTILOS } from "./lib/cv/por-pais";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { plataformasPorPais, servicioEmpleoDe } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const cl = m.PAISES.CL;
    const cv = (m.ESTILOS || []).find(e => e.codigo === "CL");
    const casos = [
      ["ingreso minimo mayo 2026", cl?.salarioMinimo, 553553],
      ["slug", cl?.slug, "chile"],
      ["paisPorNombre", m.paisPorNombre("Chile"), "CL"],
      ["Guzzi lo detecta", m.detectarPais("busco trabajo en Chile")?.codigo, "cl"],
      ["el chile jalapeno no es Chile", m.detectarPais("empacador de chile jalapeño en Sinaloa")?.codigo ?? null, null],
      ["requisitos", m.requisitosDe("CL")?.codigo, "CL"],
      ["cedula en 30 dias", m.getPrimerosPasos("CL")?.papeleo.documentos.some(d => /cédula/i.test(d.nombre) && /30 días/.test(d.tiempoObtener)), true],
      ["CV: antecedentes", (cv?.noPongas || []).some(t => /antecedentes/.test(t)), true],
      ["Argentina via Mercosur", m.movilidadDe("AR", "CL").regimen, "acuerdo_regional"],
      ["Peru NO", m.movilidadDe("PE", "CL").regimen, "visado_general"],
      ["Colombia NO", m.movilidadDe("CO", "CL").regimen, "visado_general"],
      ["Espana no", m.movilidadDe("ES", "CL").regimen, "visado_general"],
      ["SENCE en Chile", m.plataformasPorPais("CL").some(p => p.id === "sence-cursos-en-linea"), true],
      ["bolsa publica", m.servicioEmpleoDe("CL")?.nombre, "Bolsa Nacional de Empleo"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── ARGENTINA, PAÍS COMPLETO (5 nov 2026) ────────────────────────────────────
//
// Lo propio de Argentina: el Mercosur allí incluye a Venezuela y a los
// asociados, España tiene movilidad de jóvenes, y los anuncios de encuestas
// pagadas (una cuarta parte de lo que daba Careerjet) no entran como ofertas.
test("Argentina es un pais completo: Mercosur con asociados, movilidad joven y sin anuncios de encuestas", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-argentina-entrada.ts", salida = ".sello-argentina.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { servicioEmpleoDe } from "./lib/cursos/plataformas";',
      'export { NO_SON_OFERTAS } from "./lib/job-search/sync-worker";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", "--external:pg", "--external:ioredis", "--external:bullmq", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const ar = m.PAISES.AR;
    const casos = [
      ["minimo de noviembre", ar?.salarioMinimo, 398800],
      ["slug", ar?.slug, "argentina"],
      ["paisPorNombre", m.paisPorNombre("Argentina"), "AR"],
      ["Guzzi lo detecta", m.detectarPais("trabajo en Argentina")?.codigo, "ar"],
      ["requisitos", m.requisitosDe("AR")?.codigo, "AR"],
      ["CUIL en primeros pasos", m.getPrimerosPasos("AR")?.papeleo.documentos.some(d => d.nombre === "CUIL"), true],
      ["Peru via Mercosur", m.movilidadDe("PE", "AR").regimen, "acuerdo_regional"],
      ["Venezuela via Mercosur", m.movilidadDe("VE", "AR").regimen, "acuerdo_regional"],
      ["Espana movilidad joven", m.movilidadDe("ES", "AR").regimen, "movilidad_joven"],
      ["Francia no", m.movilidadDe("FR", "AR").regimen, "visado_general"],
      ["bolsa publica", m.servicioEmpleoDe("AR")?.nombre, "Portal Empleo"],
      ["encuestas fuera", m.NO_SON_OFERTAS.test("Proprofit Worldwide Ltd Surveoo busca asistentes"), true],
      ["un camarero entra", m.NO_SON_OFERTAS.test("Mozo de salon para restaurante en Palermo"), false],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    const worker = leerFuente("lib/job-search/sync-worker.ts");
    return mal.length === 0 && worker.includes(".filter(j => !NO_SON_OFERTAS.test(");
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── ECUADOR, PAÍS COMPLETO (5 nov 2026) ──────────────────────────────────────
//
// Lo propio de Ecuador: usa el dólar, la residencia andina sale casi gratis,
// no hay ETT (Mandato 8) y el Ministerio del Trabajo tiene cursos en línea.
test("Ecuador es un pais completo: dolar, via andina, sin ETT y cursos del Ministerio", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-ecuador-entrada.ts", salida = ".sello-ecuador.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { plataformasPorPais, servicioEmpleoDe } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const ec = m.PAISES.EC;
    const casos = [
      ["salario basico 2026", ec?.salarioMinimo, 482],
      ["usa el dolar", ec?.moneda, "USD"],
      ["slug", ec?.slug, "ecuador"],
      ["paisPorNombre", m.paisPorNombre("Ecuador"), "EC"],
      ["Guzzi lo detecta", m.detectarPais("quiero trabajar en Ecuador")?.codigo, "ec"],
      ["sin ETT", (m.requisitosDe("EC")?.ojoCon || "").includes("Mandato 8"), true],
      ["IESS en primeros pasos", m.getPrimerosPasos("EC")?.papeleo.documentos.some(d => /IESS/.test(d.nombre)), true],
      ["Colombia via andina", m.movilidadDe("CO", "EC").titulo, "Tienes la vía andina y la del Mercosur"],
      ["Chile via Mercosur", m.movilidadDe("CL", "EC").regimen, "acuerdo_regional"],
      ["Espana no", m.movilidadDe("ES", "EC").regimen, "visado_general"],
      ["cursos del Ministerio", m.plataformasPorPais("EC").some(p => p.id === "capacitate-en-linea-ecuador"), true],
      ["bolsa publica", m.servicioEmpleoDe("EC")?.nombre, "Encuentra Empleo"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── GUATEMALA, PAÍS COMPLETO (5 nov 2026) ────────────────────────────────────
//
// Lo propio de Guatemala: permiso del Ministerio de Trabajo Y residencia de
// Migración (uno sin otro no vale), "Ciudad de Guatemala" es la capital y no
// el país entero, y su bolsa pública es Tu Empleo.
test("Guatemala es un pais completo: permiso y residencia, la capital no es el pais, Tu Empleo", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-guatemala-entrada.ts", salida = ".sello-guatemala.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { servicioEmpleoDe } from "./lib/cursos/plataformas";',
      'export { paisDeCiudad } from "./lib/guzzi/ciudades-pais";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const gt = m.PAISES.GT;
    const docs = m.getPrimerosPasos("GT")?.papeleo.documentos || [];
    const casos = [
      ["minimo no agricola 2026", gt?.salarioMinimo, 4002],
      ["slug", gt?.slug, "guatemala"],
      ["paisPorNombre", m.paisPorNombre("Guatemala"), "GT"],
      ["Guzzi detecta el pais", m.detectarPais("busco empleo en Guatemala")?.codigo, "gt"],
      ["la capital no es el pais", m.detectarPais("mesero en Ciudad de Guatemala") ?? null, null],
      ["la capital es de Guatemala", m.paisDeCiudad("Ciudad de Guatemala"), "GT"],
      ["permiso y residencia", docs.some(d => d.nombre === "Permiso de trabajo") && docs.some(d => /Residencia temporal/.test(d.nombre)), true],
      ["Espana no", m.movilidadDe("ES", "GT").regimen, "visado_general"],
      ["enlace oficial", m.movilidadDe("ES", "GT").enlaceOficial?.url, "https://igm.gob.gt/"],
      ["bolsa publica", m.servicioEmpleoDe("GT")?.nombre, "Tu Empleo (Servicio Nacional de Empleo)"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── COSTA RICA, PAÍS COMPLETO (5 nov 2026) ───────────────────────────────────
//
// Lo propio de Costa Rica: no hay permiso de trabajo aparte (lo da la
// residencia), el DIMEX y la CCSS, y el INA y la ANE ya estaban.
test("Costa Rica es un pais completo: la residencia da el permiso, DIMEX, CCSS, INA y ANE", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-costarica-entrada.ts", salida = ".sello-costarica.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre, SLUG_A_CODIGO } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { plataformasPorPais, servicioEmpleoDe } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const cr = m.PAISES.CR;
    const docs = m.getPrimerosPasos("CR")?.papeleo.documentos || [];
    const casos = [
      ["minimo no calificado 2026", cr?.salarioMinimo, 373092],
      ["slug con guion", m.SLUG_A_CODIGO?.["costa-rica"], "CR"],
      ["paisPorNombre", m.paisPorNombre("Costa Rica"), "CR"],
      ["Guzzi lo detecta", m.detectarPais("trabajo en Costa Rica")?.codigo, "cr"],
      ["sin permiso aparte", (m.requisitosDe("CR")?.siNoEresDeLaUE || []).some(t => /no hay un permiso de trabajo aparte/.test(t)), true],
      ["DIMEX y CCSS", docs.some(d => d.nombre === "DIMEX") && docs.some(d => /CCSS/.test(d.nombre)), true],
      ["Espana no", m.movilidadDe("ES", "CR").regimen, "visado_general"],
      ["INA en Costa Rica", m.plataformasPorPais("CR").some(p => p.id === "ina-costa-rica"), true],
      ["bolsa publica", m.servicioEmpleoDe("CR")?.nombre, "Agencia Nacional de Empleo"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── URUGUAY, PAÍS COMPLETO (5 nov 2026) ──────────────────────────────────────
//
// Lo propio de Uruguay: la Ley 19.254 da residencia PERMANENTE (no temporal)
// al Mercosur y asociados, con Venezuela; el BCU publica el euro; el Estado
// da garantía de alquiler; e INEFOP tiene cursos gratis.
test("Uruguay es un pais completo: residencia permanente Mercosur, garantia del Estado e INEFOP", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-uruguay-entrada.ts", salida = ".sello-uruguay.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { plataformasPorPais, servicioEmpleoDe } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const uy = m.PAISES.UY;
    const casos = [
      ["minimo desde julio", uy?.salarioMinimo, 25383],
      ["remuneracion media BPS", uy?.salarioMedio, 56920],
      ["slug", uy?.slug, "uruguay"],
      ["paisPorNombre", m.paisPorNombre("Uruguay"), "UY"],
      ["Guzzi lo detecta", m.detectarPais("empleo en Uruguay")?.codigo, "uy"],
      ["Argentina: permanente", m.movilidadDe("AR", "UY").titulo, "Tienes la residencia permanente del Mercosur"],
      ["Venezuela tambien", m.movilidadDe("VE", "UY").regimen, "acuerdo_regional"],
      ["Espana no", m.movilidadDe("ES", "UY").regimen, "visado_general"],
      ["garantia del Estado", m.getPrimerosPasos("UY")?.papeleo.documentos.some(d => d.nombre === "Garantía de alquiler"), true],
      ["INEFOP", m.plataformasPorPais("UY").some(p => p.id === "inefop-uruguay"), true],
      ["bolsa publica", m.servicioEmpleoDe("UY")?.nombre, "Vía Trabajo"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── EL SALVADOR, PAÍS COMPLETO (5 nov 2026) ──────────────────────────────────
//
// Lo propio de El Salvador: dólar, residencia temporal con oferta, y su
// servicio público de empleo es presencial (Lunes de Empleo), no un portal.
test("El Salvador es un pais completo: dolar, residencia con oferta y Lunes de Empleo", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-salvador-entrada.ts", salida = ".sello-salvador.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre, SLUG_A_CODIGO } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { servicioEmpleoDe } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const sv = m.PAISES.SV;
    const casos = [
      ["minimo comercio y servicios", sv?.salarioMinimo, 408.8],
      ["dolar", sv?.moneda, "USD"],
      ["slug con guion", m.SLUG_A_CODIGO?.["el-salvador"], "SV"],
      ["paisPorNombre", m.paisPorNombre("El Salvador"), "SV"],
      ["Guzzi lo detecta", m.detectarPais("quiero trabajar en El Salvador")?.codigo, "sv"],
      ["residencia con oferta", m.getPrimerosPasos("SV")?.papeleo.documentos.some(d => d.nombre === "Residencia temporal"), true],
      ["Espana no", m.movilidadDe("ES", "SV").regimen, "visado_general"],
      ["servicio presencial", m.servicioEmpleoDe("SV")?.nombre, "Lunes de Empleo (Ministerio de Trabajo)"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── PANAMÁ, PAÍS COMPLETO (5 nov 2026) ───────────────────────────────────────
//
// Lo propio de Panamá: España es País Amigo, pero la residencia NO exime del
// permiso de trabajo; el mínimo va por hora; "Ciudad de Panamá" es la capital.
test("Panama es un pais completo: Paises Amigos mas permiso de trabajo, minimo por hora y la capital", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-panama-entrada.ts", salida = ".sello-panama.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { servicioEmpleoDe } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const pa = m.PAISES.PA;
    const req = m.requisitosDe("PA");
    const docs = m.getPrimerosPasos("PA")?.papeleo.documentos || [];
    const casos = [
      ["minimo calculado por hora", pa?.salarioMinimo, 628],
      ["balboa", pa?.moneda, "PAB"],
      ["slug", pa?.slug, "panama"],
      ["paisPorNombre", m.paisPorNombre("Panamá"), "PA"],
      ["Guzzi lo detecta", m.detectarPais("trabajo en Panamá")?.codigo, "pa"],
      ["la capital no es el pais", m.detectarPais("mesero en Ciudad de Panamá") ?? null, null],
      ["Espana Pais Amigo", (req?.siEresDeLaUE || []).some(t => /Países Amigos/.test(t)), true],
      ["permiso de trabajo aparte", docs.some(d => d.nombre === "Permiso de trabajo") && docs.some(d => /Países Amigos/.test(d.nombre)), true],
      ["bolsa publica", m.servicioEmpleoDe("PA")?.nombre, "Empleos Panamá (MITRADEL)"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── REPÚBLICA DOMINICANA, PAÍS COMPLETO (5 nov 2026) ─────────────────────────
//
// Lo propio: contrato registrado y RT-3, el 80/20 del Código de Trabajo, y que
// "dominicana" o "argentina" como nacionalidad no se lean como el país.
test("Republica Dominicana es un pais completo: RT-3, 80/20, y la nacionalidad no es el pais", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-dominicana-entrada.ts", salida = ".sello-dominicana.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre, SLUG_A_CODIGO } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { servicioEmpleoDe } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const dom = m.PAISES.DO;
    const casos = [
      ["minimo gran empresa", dom?.salarioMinimo, 29988],
      ["slug con guion", m.SLUG_A_CODIGO?.["republica-dominicana"], "DO"],
      ["paisPorNombre", m.paisPorNombre("República Dominicana"), "DO"],
      ["Guzzi lo detecta", m.detectarPais("trabajo en República Dominicana")?.codigo, "do"],
      ["soy dominicana no es el pais", m.detectarPais("soy dominicana y busco trabajo en Madrid") ?? null, null],
      ["soy argentina no es el pais", m.detectarPais("soy argentina y busco trabajo de camarera en Bilbao") ?? null, null],
      ["Argentina sigue siendo el pais", m.detectarPais("quiero ofertas en Argentina")?.codigo, "ar"],
      ["80/20", (m.requisitosDe("DO")?.siNoEresDeLaUE || []).some(t => /80 %/.test(t)), true],
      ["RT-3", m.getPrimerosPasos("DO")?.papeleo.documentos.some(d => /RT-3/.test(d.nombre)), true],
      ["bolsa publica", m.servicioEmpleoDe("DO")?.nombre, "Servicio Nacional de Empleo (Ministerio de Trabajo)"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── HONDURAS, PAÍS COMPLETO (5 nov 2026) ─────────────────────────────────────
//
// Lo propio de Honduras: el mínimo es el promedio oficial del SAR (cada sector
// tiene el suyo), el ingreso medio está POR DEBAJO del mínimo y se dice, y el
// 90 % de la plantilla tiene que ser hondureña.
test("Honduras es un pais completo: minimo promedio del SAR, el 90 % y el SENAEH", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-honduras-entrada.ts", salida = ".sello-honduras.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { servicioEmpleoDe } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const hn = m.PAISES.HN;
    const fuente = leerFuente("lib/paises.ts");
    const casos = [
      ["minimo promedio SAR", hn?.salarioMinimo, 14917],
      ["ingreso medio INE", hn?.salarioMedio, 10356],
      ["se explica que el medio es menor", fuente.includes("Es MENOR que el mínimo"), true],
      ["slug", hn?.slug, "honduras"],
      ["paisPorNombre", m.paisPorNombre("Honduras"), "HN"],
      ["Guzzi lo detecta", m.detectarPais("busco trabajo en Honduras")?.codigo, "hn"],
      ["el 90 %", (m.requisitosDe("HN")?.siNoEresDeLaUE || []).some(t => /90 %/.test(t)), true],
      ["IHSS", m.getPrimerosPasos("HN")?.papeleo.documentos.some(d => /IHSS/.test(d.nombre)), true],
      ["Espana no", m.movilidadDe("ES", "HN").regimen, "visado_general"],
      ["bolsa publica", m.servicioEmpleoDe("HN")?.nombre, "Servicio Nacional de Empleo de Honduras (SENAEH)"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── LOS ANUNCIOS DE ENCUESTAS NO ENTRAN POR NINGUNA FUENTE (6 nov 2026) ─────
//
// El filtro estaba solo en el barrido de Careerjet. Al borrar los que ya había
// salieron 81: 71 del barrido de Careerjet, 8 de Adzuna (AT, CA, CH, ES, NZ) y
// 2 del Careerjet de fuera (guardado como "EURES_xxx"), en alemán e inglés. Se llama a upsertJobsForSync de verdad, con una base falsa
// que apunta lo que se intenta guardar.
test("los anuncios de encuestas no entran ni por Adzuna ni por el Careerjet de fuera", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-encuestas-entrada.ts", salida = ".sello-encuestas.cjs", pgFalso = ".sello-pg-falso.cjs";
  try {
    writeFileSync(entrada, 'export { upsertJobsForSync } from "./lib/job-search/sync-worker";');
    writeFileSync(pgFalso, [
      "class Pool {",
      "  query(sql, params) {",
      "    (globalThis.__selloGuardadas ||= []).push(params?.[1]);",
      "    return Promise.resolve({ rows: [{ es_nueva: true }], rowCount: 1 });",
      "  }",
      "}",
      "module.exports = { Pool };",
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--alias:pg=./${pgFalso}`, "--external:ioredis", "--external:bullmq", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    globalThis.__selloGuardadas = [];
    const nuevas = await m.upsertJobsForSync([
      { source: "ADZUNA_AT", url: "https://a.example/1", title: "Heimarbeit - Bezahlte Online-Umfragen für die Marktforschung", company: "Proprofitworld", description: "Ein internationales digitales Unternehmen", city: "Wien" },
      { source: "EURES_SOU", url: "https://a.example/2", title: "Part-time Remote Work - Market Research Assistant", company: "Proprofit Worldwide Ltd", description: "entry no experience", city: "Southampton" },
      { source: "EURES_NEW", url: "https://a.example/5", title: "Remote Work From Home Data Entry Clerk - Part Time", company: "Apex Focus Group", description: "Earn up to $750 per week part-time working from home.", city: "New York" },
      { source: "ADZUNA_CA", url: "https://a.example/3", title: "Remote Paid Online Survey Participant", company: "Clubshop | US", description: "Smart, Savvy Associates", city: "Toronto" },
      { source: "ADZUNA_AT", url: "https://a.example/4", title: "Kellner/in", company: "Hotel Sacher", description: "Service im Restaurant", city: "Wien" },
    ], "OTRO", "at");
    const guardadas = globalThis.__selloGuardadas;
    const bien = nuevas === 1 && guardadas.length === 1 && guardadas[0] === "Kellner/in";
    if (!bien) console.log(`      guarda ${guardadas.length} (${guardadas.join(" | ")}), deberia guardar solo "Kellner/in"`);
    return bien;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida, pgFalso]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── EL TÍTULO DE LA PÁGINA DE UN PAÍS DE HABLA HISPANA (6 nov 2026) ──────────
//
// Decía "Ofertas de empleo para españoles" también en España, México o
// Colombia. Allí nombra sus ciudades; en el resto sigue como estaba.
test("el titulo de un pais de habla hispana no dice 'para españoles'", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-titulo-entrada.ts", salida = ".sello-titulo.cjs";
  try {
    writeFileSync(entrada, [
      'export { generateMetadata } from "./app/trabajar-en/[pais]/page";',
      'export { LISTA_PAISES } from "./lib/paises";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", "--packages=external", "--jsx=automatic", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const titulo = async (slug) => (await m.generateMetadata({ params: Promise.resolve({ pais: slug }) })).title;
    const casos = [
      ["Colombia", await titulo("colombia"), "Trabajar en Colombia — Ofertas de empleo en Bogotá, Medellín y Cali 🇨🇴"],
      ["España", await titulo("espana"), "Trabajar en España — Ofertas de empleo en Madrid, Barcelona y Valencia 🇪🇸"],
      ["Alemania sigue igual", await titulo("alemania"), "Trabajar en Alemania — Ofertas de empleo para españoles 🇩🇪"],
    ];
    const hispanos = m.LISTA_PAISES.filter(p => p.idioma === "es");
    for (const p of hispanos) {
      const t = await titulo(p.slug);
      if (/para españoles|undefined/.test(t)) casos.push([p.nombre, t, "sin 'para españoles' ni huecos"]);
    }
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0 && hispanos.length >= 14;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── CADA UNO EN SU SITIO: AUTORRELLENOS Y NADA DE ESPAÑA POR DEFECTO (7 nov 2026)
//
// Prueba desde Colombia y México: no había autorrellenos, el registro decía
// "Ej: Madrid, Barcelona...", salarios empezaba en España, la portada proponía
// Madrid, las páginas /empleo de Medellín sugerían "vendedor en madrid" y los
// sueldos salían como "9451 - 11000 per month". Y la app no sabía de qué país
// eran Soacha, Zipaquirá o Coyoacán. Se compila el código de verdad.
test("cada uno en su sitio: ciudades y oficios de su pais, municipios del barrido y sueldos con moneda", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-su-sitio-entrada.ts", salida = ".sello-su-sitio.cjs";
  try {
    writeFileSync(entrada, [
      'export * from "./lib/sugerencias";',
      'export { sueldoVisible } from "./lib/sueldo-visible";',
      'export { paisDeCiudad, paisesDeCiudad } from "./lib/guzzi/ciudades-pais";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const ciudad = (pais, escrito) => m.filtrarSugerencias(m.ciudadesDe(pais), escrito);
    const puesto = (pais, escrito, persona) => m.filtrarSugerencias(m.puestosDe(pais, persona ?? pais), escrito);
    const textos = (pais) => m.ciudadesDe(pais).map(s => s.texto);
    const casos = [
      // Autorrellenos de ciudad: del país, con tildes, aunque se escriban sin ellas.
      ["Bogotá primero", ciudad("CO", "bog")[0], "Bogotá"],
      ["zipa → Zipaquirá", ciudad("CO", "zipa")[0], "Zipaquirá"],
      ["itagui → Itagüí", ciudad("CO", "itagui").includes("Itagüí"), true],
      ["queretaro sin tilde", ciudad("MX", "queretaro")[0], "Querétaro"],
      ["coyoa → Coyoacán", ciudad("MX", "coyoa").includes("Coyoacán"), true],
      ["por palabra: garza", ciudad("MX", "garza").includes("San Pedro Garza García"), true],
      ["en México no sale Madrid", ciudad("MX", "ma").includes("Madrid"), false],
      ["en España sí", ciudad("ES", "ma").includes("Madrid"), true],
      ["bien escritas (CO)", ["Facatativá", "Cúcuta", "Ibagué", "Popayán", "Montería", "Tuluá", "Jamundí", "Chía"].every(c => textos("CO").includes(c)), true],
      ["bien escritas (MX)", ["Álvaro Obregón", "San Nicolás de los Garza", "Gustavo A. Madero", "Cuautitlán Izcalli", "Torreón", "Tlajomulco de Zúñiga", "Ciudad de México"].every(c => textos("MX").includes(c)), true],
      ["una letra no sugiere", ciudad("CO", "b").length, 0],
      // Oficios como se dicen allí.
      ["mesero en México", puesto("MX", "mes").includes("mesero"), true],
      ["camarero no en México", puesto("MX", "cama").includes("camarero"), false],
      ["chofer, almacenista y ayudante general", ["chofer", "almacenista", "ayudante general"].every(p => m.puestosDe("MX", "MX").includes(p)), true],
      ["Colombia: conductor y auxiliar", puesto("CO", "cond").includes("conductor") && puesto("CO", "auxi").includes("auxiliar de bodega"), true],
      ["camarero en España", puesto("ES", "cam").includes("camarero"), true],
      ["mesero no en España", m.puestosDe("ES", "ES").includes("mesero"), false],
      ["Alemania para quien está en México", puesto("DE", "kel", "MX").includes("Kellner") && puesto("DE", "mes", "MX").includes("mesero"), true],
      // Ejemplos y portada.
      ["ejemplo España", m.ejemploCiudades("ES"), "Ej: Madrid, Barcelona..."],
      ["ejemplo Colombia", m.ejemploCiudades("CO"), "Ej: Bogotá, Medellín..."],
      ["ejemplo México", m.ejemploCiudades("MX"), "Ej: Ciudad de México, Guadalajara..."],
      ["oficios de ejemplo en México", /mesero/.test(m.ejemploPuestos("MX")) && !/camarera/.test(m.ejemploPuestos("MX")), true],
      ["portada desde Bogotá", m.ciudadPorDefecto("CO"), "Bogotá"],
      ["portada desde CDMX", m.ciudadPorDefecto("MX"), "Ciudad de México"],
      ["portada sin pais", m.ciudadPorDefecto(null), "Madrid"],
      // De qué país es cada municipio, sin romper los homónimos.
      ...[["Soacha", "CO"], ["Zipaquirá", "CO"], ["Bello", "CO"], ["Envigado", "CO"], ["Itagüí", "CO"], ["Apodaca", "MX"], ["Tlaquepaque", "MX"], ["San Pedro Tlaquepaque", "MX"], ["Coyoacán", "MX"]]
        .map(([c, p]) => [`${c} es ${p}`, m.paisDeCiudad(c), p]),
      ["Guadalajara desde España", m.paisDeCiudad("Guadalajara", "ES"), "ES"],
      ["Guadalupe desde España", m.paisDeCiudad("Guadalupe", "ES"), "ES"],
      ["Guadalupe sin bandera", m.paisDeCiudad("Guadalupe"), "MX"],
      ["Durango desde España", m.paisDeCiudad("Durango", "ES"), "ES"],
      ["Santa Catarina sin bandera es Brasil", m.paisDeCiudad("Santa Catarina"), "BR"],
      ["Santa Catarina desde México", m.paisDeCiudad("Santa Catarina", "MX"), "MX"],
      ["Valencia sigue siendo España", m.paisDeCiudad("Valencia", "ES"), "ES"],
      ["la pagina de Guadalajara duda", m.paisesDeCiudad("guadalajara").length > 1, true],
      ["mesero aclara Guadalajara", m.paisPorVocabulario(m.paisesDeCiudad("guadalajara"), "mesero"), "MX"],
      ["camarero no la aclara", m.paisPorVocabulario(m.paisesDeCiudad("guadalajara"), "camarero"), null],
      // Los sueldos, en español y con su moneda; sin inventar.
      ["per month en México", m.sueldoVisible("9451 - 11000 per month", "MX"), "9.451-11.000 MXN al mes"],
      ["sin periodo en Colombia", m.sueldoVisible("156000 - 156000", "CO"), "156.000 COP"],
      ["con $ en México", m.sueldoVisible("$12,000 - $15,000 a month", "MX"), "12.000-15.000 MXN al mes"],
      ["año en España", m.sueldoVisible("30000 - 35000 per year", "ES"), "30.000-35.000 € al año"],
      ["con decimales por hora", m.sueldoVisible("12,50 €/hora", "ES"), "12,50 € la hora"],
      ["sin país, sin moneda inventada", m.sueldoVisible("9451 - 11000 per month", null), "9.451-11.000 al mes"],
      ["sin país, la que traía", m.sueldoVisible("18.000 € - 22.000 €", null), "18.000-22.000 €"],
      ["lo que no entiende, tal cual", m.sueldoVisible("Salario competitivo + comisiones", "MX"), "Salario competitivo + comisiones"],
      ["oficios de una página de Colombia", m.puestosParecidos("CO").includes("camarero") || m.puestosParecidos("CO").includes("dependiente"), false],
    ];
    // TODOS los municipios del barrido de Careerjet de México y Colombia: de
    // qué país son (con su bandera puesta) y que salen en los autorrellenos.
    const worker = leerFuente("lib/job-search/sync-worker.ts");
    const REGIONES = new Set(["colombia", "mexico", "antioquia", "cundinamarca", "valle del cauca", "atlantico", "santander", "bolivar",
      "risaralda", "caldas", "tolima", "norte de santander", "meta", "boyaca", "cordoba", "cesar", "magdalena", "huila", "narino",
      "quindio", "cauca", "sucre", "la guajira", "casanare", "choco", "caqueta", "arauca", "putumayo", "san andres", "amazonas",
      "guaviare", "vichada", "vaupes", "guainia", "estado de mexico", "jalisco", "nuevo leon", "baja california", "coahuila",
      "yucatan", "sonora", "quintana roo", "tamaulipas", "morelos", "michoacan", "sinaloa", "hidalgo", "chiapas",
      "baja california sur", "guerrero", "tabasco", "nayarit"]);
    const faltan = [];
    for (const [cc, pais] of [["co", "CO"], ["mx", "MX"]]) {
      const bloque = (worker.match(new RegExp(`\\n  ${cc}: \\{ locale: "es_${pais}", lugares: \\[([\\s\\S]*?)\\] \\}`)) || [])[1] || "";
      const lugares = [...bloque.matchAll(/"([^"]+)"/g)].map(x => x[1].split(",")[0].trim());
      if (lugares.length < 40) faltan.push(`${pais}: no se pudo leer el barrido`);
      for (const l of lugares.filter(l => !REGIONES.has(m.sinTildes(l)))) {
        const enSugerencias = m.ciudadesDe(pais).some(s => s.claves.includes(m.sinTildes(l)));
        if (m.paisDeCiudad(l, pais) !== pais || !enSugerencias) faltan.push(`${l} (${pais})`);
      }
    }
    if (faltan.length) casos.push(["municipios del barrido", faltan.join(", "), ""]);
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// Y que las pantallas lo usen: los cuatro campos con su lista accesible, el
// registro y salarios con el país de la persona, la portada sin Madrid fijo y
// /empleo con los oficios y el sueldo del país.
test("los autorrellenos y el pais de la persona llegan a las pantallas", () => {
  const buscar = leerFuente("app/app/buscar/page.tsx");
  const perfil = leerFuente("app/app/perfil/page.tsx");
  const registro = leerFuente("app/auth/registro/page.tsx");
  const salarios = leerFuente("app/app/salarios/page.tsx");
  const apiSalarios = leerFuente("app/api/salarios/route.ts");
  const portada = leerFuente("components/BuscadorPublico.tsx");
  const empleo = leerFuente("app/empleo/[puesto]/[ciudad]/page.tsx");
  const lista = leerFuente("components/Sugerencias.tsx");
  const checks = {
    "lista accesible y de dedo": lista.includes('role: "combobox"') && lista.includes('role="listbox"') && lista.includes('role="option"') && lista.includes("minHeight: 44"),
    "buscador: puesto y ciudad": /id="buscar-keyword"[\s\S]{0,200}\{\.\.\.sugPuesto\.propsCampo\}/.test(buscar) && /id="buscar-ubicacion"[\s\S]{0,250}\{\.\.\.sugCiudad\.propsCampo\}/.test(buscar) && buscar.includes("ciudadesDe(paisSeleccionado"),
    "perfil: ciudad": /id="perfil-ciudad"[\s\S]{0,200}\{\.\.\.sugCiudad\.propsCampo\}/.test(perfil) && perfil.includes("dondeEstoy()"),
    "registro: ciudad y ejemplos del país": /id="ciudad"[\s\S]{0,250}\{\.\.\.sugCiudad\.propsCampo\}/.test(registro) && registro.includes("placeholder={ejemploCiudades(paisDeAqui)}") && !registro.includes('placeholder="Ej: Madrid, Barcelona..."') && registro.includes("placeholder={ejemploPuestos(paisDeAqui)}"),
    "salarios: país de la persona, sus oficios y su moneda": salarios.includes("dondeEstoy()") && salarios.includes("puestosDe(") && !salarios.includes("PUESTOS_POPULARES") && salarios.includes('country.code === "ES" ? "€" : country.currency') && salarios.includes('!topCargando && country.code === "ES"'),
    "salarios: mesero casa con camarero": (apiSalarios.match(/claveDeReferencia\(/g) || []).length === 3,
    "portada sin Madrid fijo": !portada.includes('useState("Madrid")') && portada.includes("ciudadPorDefecto(dondeEstoy())"),
    "/empleo con el país de la ciudad": empleo.includes("paisesDeCiudad(ciudadFmt)") && empleo.includes("sueldoVisible(") && empleo.includes("puestosParecidos(paisPagina)"),
  };
  const fallos = Object.entries(checks).filter(([, ok]) => !ok).map(([n]) => n);
  if (fallos.length) console.log("      " + fallos.join(" · "));
  return fallos.length === 0;
});

// ── PORTALES DE EMPLEO (Domestiko...) NO SON QUIEN CONTRATA (8 nov 2026) ─────
//
// 12.231 ofertas vivas tenían como empresa Domestiko.com y un correo
// @domestiko.com: "Enviar CV" mandaba el currículum al portal, y como el freno
// de 15 días es por dirección, al escribir a una se tachaban todas. Ahora un
// portal no ofrece envío por correo (pantalla Y servidor Y cola), la marca de
// "enviado" es por oferta y por persona, y el aviso de la misma empresa dice la
// fecha en que podrá volver a escribirles.
test("los portales de empleo no reciben CVs y 'enviado' se marca por oferta y por persona", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-portales-entrada.ts", salida = ".sello-portales.cjs";
  try {
    writeFileSync(entrada, 'export * from "./lib/job-search/portales-empleo";\nexport * from "./lib/cv-sender/marca-envio";\nexport { correoCreibleParaOferta } from "./lib/job-search/correo-oferta";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const checks = {};

    // 1. Qué es un portal y qué no (una ETT real SÍ recibe CV).
    // 13 nov 2026, decisión de Michel: Domestiko es una agencia y SÍ recibe el CV,
    // dirigido al puesto, con el freno de 15 días por dirección Y puesto.
    checks["Domestiko, en sus tres grafías, es una agencia que recibe el CV por puesto (no un portal)"] =
      ["domestiko.com", "Domestiko.Com", "Domestiko"].every((e) => !m.esOfertaDePortal({ empresa: e }))
      && !m.esOfertaDePortal({ correo: "jobs@domestiko.com" })
      && m.esAgenciaPorPuesto("jobs@domestiko.com") && m.esAgenciaPorPuesto("info@mail.domestiko.com")
      && !m.esAgenciaPorPuesto("rrhh@notdomestiko.com") && !m.esAgenciaPorPuesto("rrhh@acciona.es") && m.TOPE_DIARIO_AGENCIA === 3;
    checks["Cronoshare, Superprof y Placements24 también"] =
      m.esOfertaDePortal({ empresa: "Cronoshare.com" }) && m.esOfertaDePortal({ empresa: "SuperProf" }) && m.esOfertaDePortal({ correo: "support@placements24.com" });
    checks["Adecco, Randstad, Manpower, Michael Page y una empresa corriente NO lo son"] =
      ["Adecco", "Randstad", "Manpower", "Michael Page", "Hays", "Gi Group", "Crit Interim España ETT", "Bar Pepe", "Job-Room"].every((e) => !m.esOfertaDePortal({ empresa: e }))
      && !m.esOfertaDePortal({ correo: "seleccion@randstad.es" }) && !m.esOfertaDePortal({ correo: "rrhh@notdomestiko.com" });

    // 2. El correo del portal no se vuelve a dar como correo de la empresa (búsqueda, ficha, para ti, extractor).
    checks["correoCreibleParaOferta rechaza el correo del portal, incluso con confianza alta"] =
      !m.correoCreibleParaOferta("ofertas@cronoshare.com", "Cronoshare.com", "es", "alta")
      && !m.correoCreibleParaOferta("support@placements24.com", "Placements24", "za", "media")
      && m.correoCreibleParaOferta("rrhh@acciona.es", "Acciona", "es", "media");

    // 3. Servidor: la ruta, la cola y motivoParaNoEnviar lo paran.
    checks["motivoPortalDeEmpleo devuelve motivo para el portal y null para una empresa real"] =
      !!m.motivoPortalDeEmpleo("support@placements24.com", "Lo que sea") && !!m.motivoPortalDeEmpleo("rrhh@empresa.es", "Cronoshare.com")
      && m.motivoPortalDeEmpleo("jobs@domestiko.com", "Domestiko.Com") === null
      && m.motivoPortalDeEmpleo("rrhh@acciona.es", "Acciona") === null;
    const ruta = leerFuente("app/api/cv-sender/send/route.ts");
    const worker = leerFuente("lib/cv-sender/worker.ts");
    const ds = leerFuente("lib/cv-sender/direccion-segura.ts");
    checks["la ruta de envío lo rechaza (correo o nombre) antes de nada"] =
      ruta.includes("motivoPortalDeEmpleo(companyEmail, companyName)") && ruta.indexOf("motivoPortalDeEmpleo(companyEmail, companyName)") < ruta.indexOf("await motivoParaNoEnviar(companyEmail)");
    checks["el auto-envío 'cada 4 días' no programa portales"] = /esOfertaDePortal\(\{ empresa: o\.empresa, correo: o\.emailEmpresa \}\)/.test(ruta);
    checks["el worker de la cola descarta lo que ya estaba encolado, antes de mandar nada"] =
      worker.includes("motivoPortalDeEmpleo(companyEmail, companyName)") && worker.indexOf("motivoPortalDeEmpleo(companyEmail, companyName)") < worker.indexOf("sendCVEmail(");
    checks["motivoParaNoEnviar (Guzzi, envío local) también lo para"] = ds.includes("if (motivoPortalDeEmpleo(email)) return motivoPortalDeEmpleo(email);");
    checks["el agente automático salta los portales"] = leerFuente("app/api/agente/run/route.ts").includes("esOfertaDePortal({ empresa: oferta.empresa, correo: oferta.emailEmpresa })");
    checks["la propagación de correos del servidor no reparte los de portales"] =
      ["domestiko.com", "cronoshare.com", "superprof.com", "placements24.com"].every((d) => leerFuente("scripts/vps/correo-por-empresa.sql").includes(`'${d}'`))
      && leerFuente("scripts/vps/propagar-emails.sql").includes("JOIN correo_por_empresa m");

    // 4. Pantalla: tarjeta, ficha, chat de Guzzi y notificaciones ofrecen la web, no el correo.
    const tarjeta = leerFuente("components/JobCard.tsx"), ficha = leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx");
    checks["la tarjeta ofrece 'Inscribirme en la oferta' y no el botón de correo"] =
      tarjeta.includes("esOfertaDePortal({ empresa, correo: emailEmpresa })") && tarjeta.includes('"Inscribirme en la oferta"') && tarjeta.includes("aWeb ? null : (");
    checks["la ficha ofrece 'Inscribirme en la oferta' y no el botón de correo"] =
      ficha.includes("esOfertaDePortal({ empresa: oferta.empresa, correo: oferta.email_empresa })") && ficha.includes('"Inscribirme en la oferta"') && ficha.includes("aWeb ? (oferta.url ? (") && ficha.includes("|| aWeb || marca) return;");
    checks["Guzzi (lista, envío a todas, panel) y notificaciones no mandan CV a portales"] =
      leerFuente("components/GusiChat.tsx").includes("todas.filter(j => !esOfertaDePortal({ empresa: j.empresa }))")
      && leerFuente("components/GusiChat.tsx").includes("Inscribirme en la oferta")
      && leerFuente("components/ChatSendPanel.tsx").includes("esOfertaDePortal({ empresa: target.empresa, correo: target.email })")
      && leerFuente("app/app/notificaciones/page.tsx").includes("esOfertaDePortal({ empresa: oferta.empresa })");

    // 5. La marca de 'enviado' es por oferta y por persona; la misma empresa dice la fecha.
    const envio = { company_email: "rrhh@acme.es", company_url: "https://www.adzuna.es/details/111", company_name: "Acme", job_title: "Camarero", status: "entregado", sent_at: "2026-11-03T10:00:00Z", created_at: "2026-11-03T10:00:00Z" };
    const hoy = new Date("2026-11-08T10:00:00Z");
    const esa = m.marcaDeOferta([envio], { url: "https://adzuna.es/details/111?utm=x", titulo: "Camarero", empresa: "Acme", correo: "rrhh@acme.es" }, hoy);
    const otra = m.marcaDeOferta([envio], { url: "https://www.adzuna.es/details/222", titulo: "Cocinero", empresa: "Acme", correo: "rrhh@acme.es" }, hoy);
    const otraEmpresa = m.marcaDeOferta([envio], { url: "https://www.adzuna.es/details/333", titulo: "Camarero", empresa: "Beta", correo: "rrhh@beta.es" }, hoy);
    const otraPersona = m.marcaDeOferta([], { url: "https://www.adzuna.es/details/111", titulo: "Camarero", empresa: "Acme", correo: "rrhh@acme.es" }, hoy);
    const pasados15 = m.marcaDeOferta([envio], { url: "https://www.adzuna.es/details/222", titulo: "Cocinero", empresa: "Acme", correo: "rrhh@acme.es" }, new Date("2026-11-20T10:00:00Z"));
    const antiguo = m.marcaDeOferta([{ ...envio, company_url: null }], { url: "https://www.adzuna.es/details/999", titulo: "camarero", empresa: "ACME", correo: "" }, hoy);
    const fallido = m.marcaDeOferta([{ ...envio, status: "fallido" }], { url: envio.company_url, titulo: "Camarero", empresa: "Acme", correo: "rrhh@acme.es" }, hoy);
    checks["marca SOLO la oferta a la que se mandó el CV (misma URL aunque cambie el rastreo)"] = esa?.tipo === "esta-oferta";
    checks["otra oferta de la misma empresa NO se da por enviada: dice el 3 nov y el 18 nov"] =
      otra?.tipo === "misma-empresa" && /3 nov/.test(otra.texto) && /18 nov/.test(otra.texto) && /podrás volver a escribirles/.test(otra.texto);
    checks["otra empresa, otra persona sin envíos, pasados 15 días y un envío fallido: sin marca"] =
      otraEmpresa === null && otraPersona === null && pasados15 === null && fallido === null;
    checks["los envíos antiguos sin URL se reconocen por puesto y empresa"] = antiguo?.tipo === "esta-oferta";

    // 6. Por persona: se lee con su sesión (RLS) y la caché no pasa de una persona a otra.
    const cli = leerFuente("lib/cv-sender/mis-envios-cliente.ts");
    checks["los envíos salen de la sesión de cada persona, con RLS y caché por persona"] =
      cli.includes('.eq("user_id", userId)') && cli.includes("guardado.userId === userId")
      && /CREATE POLICY "cv_sends_select_own"[\s\S]*USING \(auth\.uid\(\) = user_id\)/.test(leerFuente("supabase/migrations/012_blindar_plan_y_envios.sql"));
    checks["el envío guarda la URL de la oferta y el servidor responde con la fecha"] =
      leerFuente("lib/cv-sender/tracker.ts").includes("...(extras?.company_url && { company_url: extras.company_url })")
      && leerFuente("lib/cv-sender/scheduler.ts").includes("avisoMismaEmpresa(ultimo).texto");

    const fallos = Object.entries(checks).filter(([, ok]) => !ok).map(([n]) => n);
    if (fallos.length) console.log("      " + fallos.join("\n      "));
    return fallos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── CAREERJET NO SE DISFRAZA DE EURES NI INVENTA UNA "EMPRESA EUROPEA" (6 nov 2026)
//
// fetchCareerjetGlobal guarda sus ofertas como "EURES_xxx" (error histórico:
// el nombre forma parte del id y no se cambia en la base) y, si Careerjet no
// dice la empresa, "Empresa europea", también en EE. UU. o Japón. Lo que se
// enseña decía "EURES", "EURES España" o "EURES Europa" en ~595.000 ofertas que
// no vienen de EURES, y "Empresa europea" en ~9.000, también a Google.
test("las ofertas de Careerjet no dicen que vienen de EURES ni de una 'Empresa europea'", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salidaE = ".sello-empresa-visible.cjs", salidaG = ".sello-job-posting.cjs";
  try {
    for (const [ent, sal] of [["lib/job-search/empresa-visible.ts", salidaE], ["lib/seo/job-posting.ts", salidaG]]) {
      execFileSync("npx", ["esbuild", ent, "--bundle", "--format=cjs", "--platform=node", "--packages=external",
        `--outfile=${sal}`, "--log-level=error"], { stdio: "pipe", shell: true });
    }
    const { empresaVisible } = await import(`../${salidaE}`);
    const { empresaParaGoogle } = await import(`../${salidaG}`);
    const rutas = ["app/api/jobs/search/route.ts", "app/api/jobs/detail/route.ts", "app/api/jobs/by-ids/route.ts",
      "app/api/gusi/chat/route.ts", "app/api/email/retention/route.ts"];
    const sinArreglar = rutas.filter(r => !leerFuente(r).includes("empresaVisible("));
    if (sinArreglar.length) console.log("      sin empresaVisible: " + sinArreglar.join(", "));
    const detalle = leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx");
    return empresaVisible("Empresa europea") === "Ver en oferta"
      && empresaVisible("  ") === "Ver en oferta"
      && empresaVisible("Mercadona") === "Mercadona"
      && empresaParaGoogle("Empresa europea") === null
      && empresaParaGoogle("Mercadona") === "Mercadona"
      && sinArreglar.length === 0
      // 13 nov 2026: ninguna pantalla nombra ya la fuente (ni EURES ni Careerjet ni Adzuna).
      && !/fuenteVisible|EURES_/.test(leerFuente("components/JobCard.tsx"))
      && !/nombreFuente|EURES_/.test(leerFuente("app/empleo/oferta/[id]/page.tsx"))
      && !/formatSource|"EURES_ESP":|"ADZUNA_ES": "Adzuna"/.test(detalle);
  } finally {
    for (const f of [salidaE, salidaG]) { try { unlinkSync(f); } catch { /* no existe */ } }
  }
});

// ── NI LA IP DEL SERVIDOR NI EL TOKEN DE DESPLIEGUE EN EL REPOSITORIO PÚBLICO ──
//
// El 6 nov 2026 la IP del VPS estaba en el código (user_ip de Careerjet), en
// ROADMAP.md y PROGRESS.md, y el webhook de Easypanel CON SU TOKEN en
// .github/workflows/deploy.yml. Careerjet acepta user_ip=127.0.0.1.
test("ni la IP del servidor ni el token del webhook de Easypanel estan en el repositorio", () => {
  const userIps = ["lib/job-search/sync-worker.ts", "lib/job-search/real-search.ts"]
    .flatMap(f => [...leerFuente(f).matchAll(/user_ip=([^&`"'\s]+)/g)].map(m => m[1]));
  const flujos = readdirSync(".github/workflows").map(f => leerFuente(`.github/workflows/${f}`)).join("\n");
  const docs = ["ROADMAP.md", "PROGRESS.md", "CLAUDE.md"].map(f => leerFuente(f)).join("\n") + flujos;
  const ipsPublicas = (docs.match(/\b(\d{1,3}\.){3}\d{1,3}\b/g) || [])
    .filter(ip => !/^(127\.|0\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(ip));
  if (ipsPublicas.length) console.log("      IP publica en documentos o flujos: " + ipsPublicas.length);
  return userIps.length >= 3
    && userIps.every(v => v === "127.0.0.1")
    && !/\/api\/deploy\/[0-9a-f]{20,}/.test(flujos)
    && ipsPublicas.length === 0;
});

// ── CADA PAIS DE LATINOAMERICA TIENE SU FORMACION PUBLICA GRATIS (6 nov 2026) ─
//
// Un pais "completo" son ofertas + papeles + CV + cursos. Argentina,
// Guatemala, El Salvador, Panama, Republica Dominicana y Honduras entraron sin
// sus cursos publicos. Se compila de verdad y se pregunta pais por pais.
test("cada pais de Latinoamerica de la app tiene al menos una plataforma de formacion propia", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-cursos-latam-entrada.ts", salida = ".sello-cursos-latam.cjs";
  try {
    writeFileSync(entrada, [
      'export { LISTA_PAISES } from "./lib/paises";',
      'export { plataformasPorPais } from "./lib/cursos/plataformas";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const latam = ["MX", "BR", "CO", "PE", "CL", "AR", "EC", "GT", "CR", "UY", "SV", "PA", "DO", "HN", "VE", "NI", "PY", "BO"]
      .filter(c => m.LISTA_PAISES.some(p => p.codigo === c));
    const sinCursos = latam.filter(c => !m.plataformasPorPais(c).some(p => p.alcance?.tipo === "paises" && p.alcance.codigos.includes(c)));
    if (sinCursos.length) console.log("      sin formacion propia: " + sinCursos.join(", "));
    return latam.length >= 14
      && sinCursos.length === 0
      && m.plataformasPorPais("PA").some(p => p.id === "inadeh-panama")
      && !m.plataformasPorPais("GT").some(p => p.id === "inadeh-panama");
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* no existe */ } }
  }
});

// ── LO QUE LA WEB DICE DE SI MISMA TIENE QUE SER VERDAD (6 nov 2026) ─────────
//
// La pagina de funciones decia que en Android se usa desde el navegador (esta
// en Google Play desde el 20 ago 2026) y que el tablero avisa de "cuando toca
// insistir" (ese aviso no existe). Y el "75 % de los CVs lo descarta un robot"
// no tiene estudio detras: Guzzi ya lo tiene prohibido (lib/guzzi/prompts.ts),
// pero seguia en el marketing.
test("la web no dice que Android va por el navegador ni promete avisos que no existen", () => {
  const f = leerFuente("lib/funciones.ts");
  const enPlay = /const YA_EN_GOOGLE_PLAY = true;/.test(leerFuente("app/descargar/DescargaClient.tsx"));
  return !f.includes("cuándo toca insistir")
    && (!enPlay || !/En Android se usa desde el navegador/.test(f))
    && (!enPlay || f.includes("Google Play"));
});

// ── LA VOZ DE LA ENTREVISTA NO SE QUEDA MUDA SIN AVISAR (8 nov 2026) ─────────
//
// En el ordenador de Michel la entrevista no se oia: si el navegador no deja
// sonar (NotAllowedError), voz.ts terminaba en silencio. Ahora avisa a la
// pantalla, que ensena "Pulsa para oir al entrevistador", y con ese toque
// sigue desde el clip que no sono. Se compila voz.ts y se le da un Audio falso.
test("si el navegador bloquea la voz de la entrevista, se pide un toque y sigue desde ese clip", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-voz.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/entrevistas/voz.ts", "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const sonados = []; let bloquear = true;
    class AudioFalso {
      constructor() { this.src = ""; this.onended = null; this.onerror = null; }
      play() {
        if (bloquear) { const e = new Error("bloqueado"); e.name = "NotAllowedError"; return Promise.reject(e); }
        sonados.push(this.src); setTimeout(() => this.onended && this.onended(), 0); return Promise.resolve();
      }
      pause() {}
    }
    globalThis.Audio = AudioFalso; globalThis.window = { speechSynthesis: { cancel() {} } };
    const v = await import(`../${salida}`);
    let reintentar = null; let fin = false;
    // Se espera a que pase (2 s como mucho), no un tiempo fijo: con 20 y 50 ms
    // fallaba a veces en el servidor cargado y paró un despliegue (27 nov 2026).
    const esperarA = async (cond) => { const limite = Date.now() + 2000; while (!cond() && Date.now() < limite) await new Promise(r => setTimeout(r, 10)); };
    v.siLaVozSeBloquea((r) => { reintentar = r; });
    v.hablar([{ id: "bienvenida", texto: "a" }, { id: "p1", texto: "b" }], () => { fin = true; });
    await esperarA(() => typeof reintentar === "function");
    const avisado = typeof reintentar === "function" && sonados.length === 0 && !fin;
    if (!avisado) return false;
    bloquear = false; reintentar();
    await esperarA(() => fin);
    const pagina = leerFuente("app/app/entrevistas/page.tsx");
    return avisado && fin && sonados.length === 2 && sonados[0].endsWith("/bienvenida.mp3") && sonados[1].endsWith("/p1.mp3")
      && pagina.includes("siLaVozSeBloquea(") && pagina.includes("Pulsa para oír al entrevistador");
  } finally {
    try { unlinkSync(salida); } catch { /* no existe */ }
    delete globalThis.Audio; delete globalThis.window;
  }
});

// La descripcion para Google decia que Guzzi envia candidaturas "24/7": los
// envios salen en horario de oficina y con el visto bueno de la persona (7 nov).
test("la descripcion de la web no promete envios 24/7", () => !leerFuente("app/layout.tsx").includes("24/7"));

test("el mito del '75 % lo descarta un robot' no esta en la web ni en el marketing", () => {
  const ficheros = [];
  const recorrer = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const ruta = `${dir}/${e.name}`;
      if (e.isDirectory()) { if (!["node_modules", ".next"].includes(e.name)) recorrer(ruta); }
      else if (/\.(tsx?|md)$/.test(e.name)) ficheros.push(ruta);
    }
  };
  for (const d of ["app", "components", "lib", "marketing"]) recorrer(d);
  const conMito = ficheros
    .filter(f => f !== "lib/guzzi/prompts.ts")
    // El aviso de "NO usar" de puntos-fuertes.md no cuenta como uso.
    .filter(f => /75 ?%[^\n]{0,80}(robot|ATS|descart)|(robot|ATS|descart)[^\n]{0,80}75 ?%/i
      .test(leerFuente(f).replace(/\(NO usar "el 75 %[^)]*\)/g, "")));
  if (conMito.length) console.log("      con el mito: " + conMito.join(", "));
  return ficheros.length > 100 && conMito.length === 0;
});

// ── INDIA Y SUDÁFRICA, PAÍSES 41 Y 42 (6 nov 2026) ───────────────────────────
//
// Lo propio de cada uno: India no tiene mínimo nacional (se pone el central de
// zona A y se dice), los profesores de idiomas no pagan el umbral del visado y
// "comida india" o "soy india" no son el país; Sudáfrica va por puntos y su
// mínimo mensual sale de la hora con el criterio de la ley. Los dos entran en
// el barrido diario de Adzuna.
test("India y Sudafrica son paises completos: minimos explicados, puntos, profesores de idiomas y 'india' no es siempre el pais", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-in-za-entrada.ts", salida = ".sello-in-za.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, LISTA_PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { paisDeCiudad } from "./lib/guzzi/ciudades-pais";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { paisDeZona } from "./lib/origen/donde-estoy";',
      'export { plataformasPorPais, servicioEmpleoDe } from "./lib/cursos/plataformas";',
      'export { estiloDe } from "./lib/cv/por-pais";',
      'export { estiloEntrevistaDe } from "./lib/entrevistas/por-pais";',
      'export { TERMINOS_ETT } from "./lib/ett-terminos";',
      'export { PAIS_TIMEZONE } from "./lib/timezone";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const fuente = leerFuente("lib/paises.ts");
    const plan = (leerFuente("scripts/vps/sync-adzuna-barrido.sh").match(/^PLAN=\$\{1:-"([^"]+)"\}/m) || [])[1] || "";
    const casos = [
      ["IN minimo central zona A", m.PAISES.IN?.salarioMinimo, 21502],
      ["IN medio PLFS", m.PAISES.IN?.salarioMedio, 22699],
      ["IN se dice que no hay minimo nacional", fuente.includes("India NO tiene un salario mínimo nacional"), true],
      ["ZA minimo 30,23 x 45 x 4 1/3", m.PAISES.ZA?.salarioMinimo, 5895],
      ["ZA medio QES", m.PAISES.ZA?.salarioMedio, 30611],
      ["slug IN", m.PAISES.IN?.slug, "india"],
      ["slug ZA", m.PAISES.ZA?.slug, "sudafrica"],
      ["los dos en la lista", m.LISTA_PAISES.filter(p => p.codigo === "IN" || p.codigo === "ZA").length, 2],
      ["Kolkata entre las ciudades", m.PAISES.IN?.ciudades.includes("Kolkata"), true],
      ["palabras en ingles", m.PAISES.ZA?.keywordsLaborales[0], "engineer"],
      ["India por su nombre", m.paisPorNombre("India"), "IN"],
      ["Surafrica", m.paisPorNombre("Suráfrica"), "ZA"],
      // Guzzi: el país sí; el adjetivo, no.
      ["Guzzi detecta India", m.detectarPais("busco trabajo en India")?.codigo, "in"],
      ["Guzzi detecta la India", m.detectarPais("quiero trabajar en la India")?.codigo, "in"],
      ["comida india no es el pais", m.detectarPais("cocinero de comida india en Madrid"), null],
      ["soy india no es el pais", m.detectarPais("soy india y busco trabajo en Bilbao"), null],
      ["Guzzi detecta Sudafrica", m.detectarPais("trabajo en Sudáfrica")?.codigo, "za"],
      ["sudafricana no es el pais", m.detectarPais("soy sudafricana y busco en Valencia"), null],
      // Ciudades: East London es de Sudáfrica, salvo para quien ya busca en el Reino Unido.
      ["Durban es ZA", m.paisDeCiudad("Durban"), "ZA"],
      ["Kolkata es IN", m.paisDeCiudad("Kolkata"), "IN"],
      ["East London es ZA", m.paisDeCiudad("East London"), "ZA"],
      ["East London desde el Reino Unido", m.paisDeCiudad("East London", "UK"), "UK"],
      ["London sigue siendo UK", m.paisDeCiudad("London"), "UK"],
      ["zona de Calcuta", m.paisDeZona("Asia/Calcutta"), "IN"],
      ["zona de Johannesburgo", m.paisDeZona("Africa/Johannesburg"), "ZA"],
      // Papeles.
      ["profesores de idiomas", (m.requisitosDe("IN")?.siNoEresDeLaUE || []).some(t => /profesores de idiomas/.test(t)), true],
      ["el umbral del visado no va en cifra", (m.requisitosDe("IN")?.siNoEresDeLaUE || []).some(t => /lakh|16,25/.test(t)), false],
      ["ZA por puntos", (m.requisitosDe("ZA")?.siNoEresDeLaUE || []).some(t => /100/.test(t)), true],
      ["IN FRRO", m.getPrimerosPasos("IN")?.papeleo.documentos.some(d => /FRRO/.test(d.nombre)), true],
      ["ZA SAQA", m.getPrimerosPasos("ZA")?.papeleo.documentos.some(d => /SAQA/.test(d.nombre)), true],
      ["Espana a India", m.movilidadDe("ES", "IN").regimen, "visado_general"],
      ["Mexico a Sudafrica", m.movilidadDe("MX", "ZA").regimen, "visado_general"],
      // Bolsa, cursos, CV, entrevista, agencias y hora.
      ["bolsa IN", m.servicioEmpleoDe("IN")?.nombre, "National Career Service (NCS)"],
      ["bolsa ZA", m.servicioEmpleoDe("ZA")?.nombre, "ESSA (Employment Services of South Africa)"],
      ["SWAYAM en India", m.plataformasPorPais("IN").some(p => p.id === "swayam"), true],
      ["SWAYAM no sale en España", m.plataformasPorPais("ES").some(p => p.id === "swayam"), false],
      ["NEMISA en Sudafrica", m.plataformasPorPais("ZA").some(p => p.id === "nemisa"), true],
      ["Skill India sin precio comprobado no entra", m.plataformasPorPais("IN").some(p => /skill-india/.test(p.id)), false],
      ["CV de Sudafrica sin foto", m.estiloDe("ZA")?.foto, "mejor_no"],
      ["CV de India", m.estiloDe("IN")?.foto, "opcional"],
      ["entrevista por competencias", m.estiloEntrevistaDe("IN") === m.estiloEntrevistaDe("UK") && m.estiloEntrevistaDe("ZA") === m.estiloEntrevistaDe("UK"), true],
      ["labour broker", m.TERMINOS_ETT.ZA?.[0], "labour broker"],
      ["hora de India", m.PAIS_TIMEZONE.IN, "Asia/Kolkata"],
      ["hora de Sudafrica", m.PAIS_TIMEZONE.ZA, "Africa/Johannesburg"],
      // Adzuna: en el barrido diario, con 20 páginas.
      ["barrido de India", plan.split(" ").includes("in:20"), true],
      ["barrido de Sudafrica", plan.split(" ").includes("za:20"), true],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── SEÑALES DE ESTAFA EN CADA OFERTA (6 nov 2026) ─────────────────────────────
//
// Juntamos ofertas de terceros de 40 paises y con ellas entran estafas. Se
// avisa (no se acusa ni se borra) cuando la oferta te pide pagar, te pide datos
// del banco o codigos, o promete dinero facil desde casa. Lo mas importante es
// NO marcar una oferta buena: medido el 6 nov 2026 sobre 60.000 ofertas reales
// al azar, marco 12 y las 12 eran paneles de "focus groups" pagados disfrazados
// de "Data Entry Clerk" (como los de encuestas). Se compila el codigo de verdad.
test("las senales de estafa avisan de las malas y no tocan las buenas", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-senales-estafa.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/job-search/senales-estafa.ts", "--bundle", "--format=cjs", "--platform=node",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const { senalesDeEstafa } = await import(`../${salida}`);
    const cod = (titulo, descripcion) => senalesDeEstafa({ titulo, descripcion }).map(s => s.codigo).join(",");
    const casos = [
      // Malas: la campaña de INCIBE y Guardia Civil (jul 2026), la FTC y lo que entro de verdad
      ["examen medico de pago", cod("Socorrista verano", "Para darte de alta debes abonar 45 € del examen médico."), "pago"],
      ["codigo por SMS", cod("Auxiliar administrativo", "Envíanos tu número de cuenta y el código que te llegue por SMS."), "datos"],
      ["dinero facil", cod("Trabajo desde casa", "Gana 150 € al día desde casa sin experiencia, solo con tu móvil."), "dinero_facil"],
      ["kit de inicio", cod("Customer agent", "There is a registration fee of $50 for the starter kit."), "pago"],
      ["likes pagados", cod("Asistente", "Tareas pagadas: dando likes a productos de tiendas online."), "dinero_facil"],
      ["focus group real", cod("Remote Work From Home Data Entry Clerk", "Work part-time from home and earn up to $750 per week. Data Entry experience not required."), "dinero_facil"],
      // Buenas que se parecen: no pueden dar nada
      ["CV por WhatsApp", cod("Camarero/a", "Envía tu CV por WhatsApp al 600 000 000. Salario 1.400 € al mes."), ""],
      ["la empresa paga el curso", cod("Carretillero", "La empresa paga la formación y el curso de carretillero."), ""],
      ["copia de cedula", cod("Operario", "Requisitos: copia de cédula, antecedentes y dos referencias laborales."), ""],
      ["no hay que pagar", cod("Recepcionista", "No hay que pagar nada para participar. Sin coste de inscripción."), ""],
      ["no registration fee", cod("Travel agent", "No registration fee. Training provided by the company."), ""],
      ["repartidor con furgoneta", cod("Repartidor", "Gana hasta 80 € al día con tu propia furgoneta. Experiencia mínima de un año."), ""],
      ["reconocimiento a cargo", cod("Dependienta", "El reconocimiento médico corre a cargo de la empresa."), ""],
      ["community manager", cod("Community manager", "Gestionarás redes sociales: likes, comentarios y campañas de la marca."), ""],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da "${dio}", deberia "${quiere}"`).join(" · "));
    const ficha = leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx");
    return mal.length === 0
      && ficha.includes("senalesDeEstafa({") && ficha.includes("{senales.length > 0 && (")
      && leerFuente("components/JobCard.tsx").includes("senalesDeEstafa({ titulo, empresa, descripcion })");
  } finally {
    try { unlinkSync(salida); } catch { /* no existe */ }
  }
});

// ── VENEZUELA Y NICARAGUA, PAÍSES 43 Y 44 (6 nov 2026) ───────────────────────
//
// Lo propio de cada uno: en Venezuela el mínimo legal (130 Bs) y el ingreso
// integral (240 US$ en bonos) son cosas distintas y van en sitios distintos A
// PROPÓSITO, y el salario medio no es oficial y se dice. En Nicaragua, el
// promedio de los nueve sectores. Ninguno tiene bolsa pública comprobada, y no
// se inventa. Y para quien ES de allí: PEP Tutor en Colombia, España sin vía
// humanitaria, la categoría especial de Costa Rica.
test("Venezuela y Nicaragua son paises completos: minimo legal e integral separados, sin bolsa inventada y sus vias de origen", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-ve-ni-entrada.ts", salida = ".sello-ve-ni.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, LISTA_PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { paisDeCiudad } from "./lib/guzzi/ciudades-pais";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { PLATAFORMAS, plataformasPorPais, servicioEmpleoDe } from "./lib/cursos/plataformas";',
      'export { estiloDe } from "./lib/cv/por-pais";',
      'export { estiloEntrevistaDe } from "./lib/entrevistas/por-pais";',
      'export { PAIS_TIMEZONE } from "./lib/timezone";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const fuente = leerFuente("lib/paises.ts");
    const json = JSON.parse(leerFuente("public/data/salarios-minimos.json")).paises;
    const ids = m.PLATAFORMAS.map(p => p.id);
    const casos = [
      // Venezuela: el legal en la ficha, el integral en el comparador, y se explica.
      ["VE minimo legal", m.PAISES.VE?.salarioMinimo, 130],
      ["VE integral en el JSON", json.VE?.salarioMinimo, 215069],
      ["el JSON dice que no es el legal", /^NO es el salario mínimo legal/.test(json.VE?.nota || ""), true],
      ["se explica por que van separados", fuente.includes("Aquí va el LEGAL"), true],
      ["VE medio Fedecamaras", m.PAISES.VE?.salarioMedio, 253603],
      ["se dice que no hay estadistica oficial", fuente.includes("SIN ESTADÍSTICA OFICIAL"), true],
      ["NI minimo promedio", m.PAISES.NI?.salarioMinimo, 9238],
      ["NI medio INSS", m.PAISES.NI?.salarioMedio, 16447],
      ["NI en el JSON", json.NI?.salarioMinimo, 9238],
      ["slug VE", m.PAISES.VE?.slug, "venezuela"],
      ["slug NI", m.PAISES.NI?.slug, "nicaragua"],
      ["los dos en la lista", m.LISTA_PAISES.filter(p => p.codigo === "VE" || p.codigo === "NI").length, 2],
      ["palabras de VE", m.PAISES.VE?.keywordsLaborales[0], "ventas"],
      ["palabras de NI", m.PAISES.NI?.keywordsLaborales.includes("bodega"), true],
      ["Venezuela por su nombre", m.paisPorNombre("Venezuela"), "VE"],
      ["Nicaragua por su nombre", m.paisPorNombre("Nicaragua"), "NI"],
      ["Guzzi detecta Nicaragua", m.detectarPais("busco trabajo en Nicaragua")?.codigo, "ni"],
      ["Guzzi detecta Venezuela", m.detectarPais("quiero trabajar en Venezuela")?.codigo, "ve"],
      ["venezolana no es el pais", m.detectarPais("soy venezolana y busco trabajo en Madrid"), null],
      // Ciudades que se llaman igual en varios sitios.
      ["Valencia desde España", m.paisDeCiudad("Valencia", "ES"), "ES"],
      ["Valencia desde Venezuela", m.paisDeCiudad("Valencia", "VE"), "VE"],
      ["León sin pais", m.paisDeCiudad("León"), "MX"],
      ["León desde España", m.paisDeCiudad("León", "ES"), "ES"],
      ["León desde Nicaragua", m.paisDeCiudad("León", "NI"), "NI"],
      ["Maracay es VE", m.paisDeCiudad("Maracay"), "VE"],
      ["Masaya es NI", m.paisDeCiudad("Masaya"), "NI"],
      // Papeles.
      ["VE el 90 %", (m.requisitosDe("VE")?.siNoEresDeLaUE || []).some(t => /90 %/.test(t)), true],
      ["NI el 90 %", (m.requisitosDe("NI")?.siNoEresDeLaUE || []).some(t => /90 %/.test(t)), true],
      ["VE SAIME", m.getPrimerosPasos("VE")?.papeleo.documentos.some(d => /SAIME/.test(d.nombre)), true],
      ["NI cedula de residencia", m.getPrimerosPasos("NI")?.papeleo.documentos.some(d => /Cédula de residencia/.test(d.nombre)), true],
      ["España a Venezuela", m.movilidadDe("ES", "VE").regimen, "visado_general"],
      ["España a Nicaragua", m.movilidadDe("ES", "NI").regimen, "visado_general"],
      // Como país de origen.
      ["venezolano a Colombia: PEP Tutor", /PEP Tutor/.test(m.movilidadDe("VE", "CO").explicacion), true],
      ["venezolano a Colombia sigue sin acuerdo", m.movilidadDe("VE", "CO").regimen, "visado_general"],
      ["venezolano a España: se cerro la via humanitaria", /razones humanitarias/.test(m.movilidadDe("VE", "ES").explicacion), true],
      ["nicaraguense a España: sin la humanitaria", /razones humanitarias/.test(m.movilidadDe("NI", "ES").explicacion), false],
      ["iberoamericano: nacionalidad a los dos años", /dos años de residencia legal/.test(m.movilidadDe("NI", "ES").explicacion), true],
      ["venezolano a Alemania, la rama general", m.movilidadDe("VE", "DE").noTeAplica?.length, 3],
      ["nicaraguense a Costa Rica", /7 de mayo de 2026/.test(m.movilidadDe("NI", "CR").explicacion), true],
      ["español a Costa Rica, como antes", /7 de mayo de 2026/.test(m.movilidadDe("ES", "CR").explicacion), false],
      // Ni bolsa inventada ni cursos repetidos.
      ["Venezuela sin bolsa inventada", m.servicioEmpleoDe("VE"), undefined],
      ["Nicaragua sin el SEPEM sin comprobar", m.servicioEmpleoDe("NI"), undefined],
      ["INCES en Venezuela", m.plataformasPorPais("VE").some(p => p.id === "inces-campus-virtual"), true],
      ["Tecnologico Nacional en Nicaragua", m.plataformasPorPais("NI").some(p => p.id === "tecnologico-nacional-nicaragua"), true],
      ["una sola formacion propia por pais", ["VE", "NI"].every(c => m.plataformasPorPais(c).filter(p => p.alcance.tipo === "paises").length === 1), true],
      ["sin ids repetidos", new Set(ids).size, ids.length],
      ["CV de Venezuela", m.estiloDe("VE")?.nombreLocal, "Currículum vitae (CV)"],
      ["entrevista latina", m.estiloEntrevistaDe("NI") === m.estiloEntrevistaDe("ES"), true],
      ["hora de Caracas", m.PAIS_TIMEZONE.VE, "America/Caracas"],
      ["hora de Managua", m.PAIS_TIMEZONE.NI, "America/Managua"],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── MALTA, ESLOVAQUIA, ESLOVENIA Y CHIPRE, PAÍSES 45 A 48 (6 nov 2026) ───────
//
// Lo propio de cada uno: Eslovaquia pide avisar a la policía en 10 días hábiles
// aunque seas de la UE; Chipre avisa del norte; Malta, el Single Permit. Y la
// búsqueda entiende los títulos en eslovaco, esloveno y griego: en Eslovaquia
// van en plural ("Kuchári"), y la palabra en singular tiene que encontrarlos.
test("Malta, Eslovaquia, Eslovenia y Chipre son paises completos y se buscan en su idioma", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-mt-sk-si-cy-entrada.ts", salida = ".sello-mt-sk-si-cy.cjs";
  try {
    writeFileSync(entrada, [
      'export { PAISES, LISTA_PAISES, paisPorNombre } from "./lib/paises";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { paisDeCiudad } from "./lib/guzzi/ciudades-pais";',
      'export { requisitosDe } from "./lib/destinos/requisitos";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { paisDeZona } from "./lib/origen/donde-estoy";',
      'export { plataformasPorPais, servicioEmpleoDe } from "./lib/cursos/plataformas";',
      'export { estiloDe } from "./lib/cv/por-pais";',
      'export { estiloEntrevistaDe } from "./lib/entrevistas/por-pais";',
      'export { PAIS_TIMEZONE } from "./lib/timezone";',
      'export { expandirPuesto } from "./lib/job-search/sinonimos-puesto";',
      'export { coincideFiltro } from "./lib/job-search/filtros";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const json = JSON.parse(leerFuente("public/data/salarios-minimos.json")).paises;
    const sync = leerFuente("scripts/sync-minimum-wages.mjs");
    const casos = [
      ["minimo Malta (Eurostat)", m.PAISES.MT?.salarioMinimo, 994],
      ["minimo Eslovaquia", m.PAISES.SK?.salarioMinimo, 915],
      ["minimo Eslovenia", m.PAISES.SI?.salarioMinimo, 1482],
      ["minimo Chipre", m.PAISES.CY?.salarioMinimo, 1088],
      ["medio Eslovenia (SURS)", m.PAISES.SI?.salarioMedio, 2536],
      ["los cuatro en la lista", m.LISTA_PAISES.filter(p => ["MT", "SK", "SI", "CY"].includes(p.codigo)).length, 4],
      ["el JSON igual que Eurostat", ["MT", "SK", "SI", "CY"].map(c => json[c]?.salarioMinimo).join(","), "994,915,1482,1088"],
      ["el script los pide a Eurostat", /MT: "MT"/.test(sync) && /SI: "SI", SK: "SK"/.test(sync) && /CY: "CY"/.test(sync), true],
      ["Chipre por su nombre", m.paisPorNombre("Chipre"), "CY"],
      ["Slovakia", m.paisPorNombre("Slovakia"), "SK"],
      ["Guzzi detecta Eslovenia", m.detectarPais("busco trabajo en Eslovenia")?.codigo, "si"],
      ["Guzzi detecta Malta", m.detectarPais("quiero trabajar en Malta")?.codigo, "mt"],
      ["Pony Malta no es el pais", m.detectarPais("repartidor de Pony Malta en Caracas"), null],
      ["Košice es SK", m.paisDeCiudad("Košice"), "SK"],
      ["Nicosia es CY", m.paisDeCiudad("Nicosia"), "CY"],
      ["Nicosia desde Italia", m.paisDeCiudad("Nicosia", "IT"), "IT"],
      ["zona de Nicosia", m.paisDeZona("Asia/Nicosia"), "CY"],
      ["el norte de Chipre no", m.paisDeZona("Asia/Famagusta"), null],
      // Papeles.
      ["Eslovaquia: 10 dias habiles", (m.requisitosDe("SK")?.siEresDeLaUE || []).some(t => /10 días hábiles/.test(t)), true],
      ["Chipre: el norte", /norte/.test(m.requisitosDe("CY")?.ojoCon || ""), true],
      ["Malta: Single Permit", (m.requisitosDe("MT")?.siNoEresDeLaUE || []).some(t => /Single Permit/.test(t)), true],
      ["Malta: Jobsplus", m.getPrimerosPasos("MT")?.papeleo.documentos.some(d => /Jobsplus/.test(d.nombre)), true],
      ["Eslovaquia: aviso de llegada", m.getPrimerosPasos("SK")?.papeleo.documentos.some(d => /Aviso de llegada/.test(d.nombre)), true],
      ["España a Malta, libre", m.movilidadDe("ES", "MT").regimen, "libre_circulacion"],
      ["Colombia a Chipre, permiso", m.movilidadDe("CO", "CY").regimen, "visado_general"],
      ["bolsa publica Malta", m.servicioEmpleoDe("MT")?.nombre, "Jobsplus"],
      ["bolsa publica Eslovenia", !!m.servicioEmpleoDe("SI"), true],
      ["cursos de Malta", m.plataformasPorPais("MT").some(p => p.id === "jobsplus-cursos"), true],
      ["los de Malta no salen en Chipre", m.plataformasPorPais("CY").some(p => p.id === "jobsplus-cursos"), false],
      ["CV de Eslovenia: foto opcional, recomendada", m.estiloDe("SI")?.foto, "opcional"],
      ["entrevista de Malta por competencias", m.estiloEntrevistaDe("MT") === m.estiloEntrevistaDe("UK"), true],
      ["hora de Chipre", m.PAIS_TIMEZONE.CY, "Asia/Nicosia"],
      // Las palabras de búsqueda en singular encuentran los títulos en plural.
      ...[["kuchár", "kuchári"], ["čašník", "čašníci"], ["upratovačka", "upratovačky"], ["vodič", "vodiči"], ["operátor", "operátori"]]
        .map(([singular, plural]) => [`${singular} encuentra ${plural}`, m.PAISES.SK?.keywordsLaborales.includes(singular) && m.expandirPuesto(singular).includes(plural), true]),
      ["camarero en eslovaco", m.expandirPuesto("camarero").includes("čašník"), true],
      ["camarero en griego", m.expandirPuesto("camarero").includes("σερβιτόρος"), true],
      ["griego sin tilde (los títulos en mayúsculas la pierden)", m.expandirPuesto("limpieza").includes("καθαριστης"), true],
      ["parcial en griego", m.coincideFiltro("parcial", "Σερβιτόρος μερικής απασχόλησης"), true],
      ["remoto en esloveno", m.coincideFiltro("remoto", "Delo na daljavo"), true],
      ["ZTP sin tilde", m.coincideFiltro("inclusiva", "Pracovník ZTP"), true],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── LA CIUDAD SE ENCUENTRA CON TILDES Y SIN ELLAS (6 nov 2026) ───────────────
//
// La base compara translate(city, <tildes españolas>, …): solo quita las del
// español. El buscador le quitaba TODAS a lo que escribía la persona, y en
// producción "vendedor" en Brasil daba 353 con "Paulo" y 0 con "São Paulo" o
// "Sao Paulo" (la base guarda "São Paulo, Estado de São Paulo"). Se compila el
// código de verdad y se simula la base con la misma translate().
test("la ciudad se encuentra con y sin tildes: São Paulo, Košice y Málaga", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-ciudad-busqueda.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/job-search/ciudad-busqueda.ts", "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    // ILIKE '%forma%' sobre translate(city, …) en la base.
    const encuentra = (enLaBase, escrito) => m.formasDeCiudad(escrito)
      .some(f => m.quitarTildesComoLaBase(enLaBase).toLowerCase().includes(f.toLowerCase()));
    const ruta = leerFuente("app/api/jobs/search/route.ts");
    const indice = `translate(city, '${m.ACCENT_FROM}', '${m.ACCENT_TO}')`;
    const casos = [
      ["São Paulo", encuentra("São Paulo, Estado de São Paulo", "São Paulo"), true],
      ["Sao Paulo", encuentra("São Paulo, Estado de São Paulo", "Sao Paulo"), true],
      ["Košice", encuentra("Košice", "Košice"), true],
      ["Kosice", encuentra("Košice", "Kosice"), true],
      ["Málaga", encuentra("Málaga", "Málaga"), true],
      ["Malaga", encuentra("Málaga", "Malaga"), true],
      ["lo de antes sigue: Sao Paulo sin tilde en la base", encuentra("Sao Paulo", "São Paulo"), true],
      ["no encuentra lo que no es", encuentra("Bratislava", "Košice"), false],
      // En España, una sola forma: la búsqueda no se alarga.
      ["Madrid, una forma", m.formasDeCiudad("Madrid").length, 1],
      ["Málaga, una forma", m.formasDeCiudad("Málaga").length, 1],
      ["A Coruña, una forma", m.formasDeCiudad("A Coruña").length, 1],
      // La misma expresión que el índice, y el buscador la usa en sus tres consultas.
      // Desde el 30 nov las fichas buscan en ofertas_por_ciudad, hecha con la misma expresión.
      ["la expresion es la del indice", leerFuente("scripts/vps/ofertas-por-ciudad.sql").includes(indice), true],
      ["el buscador usa las formas", (ruta.match(/condicionCiudad\(/g) || []).length, 3],
      ["sin el quitatildes de antes", /function stripAccents/.test(ruta), false],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
});

// ── LA BÚSQUEDA, DEPRISA Y CON LAS MISMAS OFERTAS (7 nov 2026) ──────────────
//
// Desde el 6 nov casi todas las búsquedas agotaban los 15 s. Postgres guarda
// compiladas solo 32 expresiones regulares y "camarero" ya llevaba 44 variantes
// ("camarera", 61): al pasar de 32 las recompila en cada fila (2.000 ofertas:
// 0,2 s con 32, 14 s con 33). Ahora van juntas en 16 como mucho y encuentran
// lo mismo. Con ciudad y país, el país se mira fuera de las candidatas para que
// Postgres cruce ciudad y título (camarero en Madrid: 10-16 s → 2,3 s). La
// descripción tiene su propio tope y, si no llega, se dan las del
// título (5 s; si se corta, no se relee en el respaldo por ciudad). Las fichas
// públicas, que los rastreadores abren a miles, no pasan de
// 3 consultas a la vez ni repiten la misma. Y "CDMX", "DF" y "Bogotá D.C."
// encuentran su capital. Todo con el código de verdad compilado y la base
// simulada: se mira qué SQL lanza, no se ejecuta nada.
const SIMULADOS_RENDIMIENTO = {
  "next/server": `export const NextResponse = { json: (b, i) => new Response(JSON.stringify(b), { status: (i && i.status) || 200, headers: { "content-type": "application/json" } }) }; export class NextRequest {}`,
  "@/lib/db": `export function getPool() {
    const g = globalThis.__selloRend;
    const query = async (sql, params) => {
      g.consultas.push({ sql, params: params || [] });
      g.activas++; g.maxActivas = Math.max(g.maxActivas, g.activas);
      try {
        await new Promise((r) => setTimeout(r, g.espera || 0));
        const r = g.responder(sql, params || []);
        if (r instanceof Error) throw r;
        return { rows: r };
      } finally { g.activas--; }
    };
    return { query, connect: async () => ({ query, release() {} }) };
  }`,
  // Sin memoria salvo que la prueba la pida (g.memoria): las búsquedas no guardan nada entre una y otra.
  "@/lib/cache/redis-client": `export async function get(k) { const m = globalThis.__selloRend.memoria; return m ? (m.get(k) ?? null) : null; }
    export async function set(k, v) { const m = globalThis.__selloRend.memoria; if (m) m.set(k, typeof v === "object" ? JSON.stringify(v) : v); return true; }
    export async function incrementar(k) { const m = globalThis.__selloRend.memoria; if (!m) return 0; const n = (Number(m.get(k)) || 0) + 1; m.set(k, String(n)); return n; }
    export async function del(k) { const m = globalThis.__selloRend.memoria; if (m) m.delete(k); return true; }`,
  "@/lib/job-search/oferta-viva": `export function comprobarEnSegundoPlano() {}`,
  "@/lib/job-search/real-search": `export async function buscarOfertasReales() { return []; }`,
};
// `estado`: el nombre de la base simulada. Las pruebas van a la vez, y dos que
// usen la misma se pisan las consultas y las respuestas.
async function compilarRendimiento(nombre, codigo, estado = "__selloRend") {
  const { build } = await import("esbuild");
  const { writeFileSync, unlinkSync } = await import("node:fs");
  const entrada = `.sello-rend-${nombre}.ts`, salida = `.sello-rend-${nombre}.cjs`;
  writeFileSync(entrada, codigo);
  try {
    await build({
      entryPoints: [entrada], bundle: true, format: "cjs", platform: "node", outfile: salida,
      tsconfig: "tsconfig.json", logLevel: "silent", external: ["pg", "redis", "ioredis", "bullmq"],
      plugins: [{ name: "simulados", setup(b) {
        const filtro = new RegExp("^(" + Object.keys(SIMULADOS_RENDIMIENTO).map((n) => n.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&")).join("|") + ")$");
        b.onResolve({ filter: filtro }, (a) => ({ path: a.path, namespace: "simulado" }));
        b.onLoad({ filter: /.*/, namespace: "simulado" }, (a) => ({ contents: SIMULADOS_RENDIMIENTO[a.path].replaceAll("__selloRend", estado), loader: "js" }));
      } }],
    });
    return await import(`../${salida}?${Date.now()}`);
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
}
globalThis.__selloRend = { consultas: [], activas: 0, maxActivas: 0, espera: 0, responder: () => [] };

test("los sinónimos van en 16 expresiones como mucho y encuentran lo mismo; CDMX, DF y Bogotá D.C. son su capital", async () => {
  try {
    const m = await compilarRendimiento("puestos", 'export { expandirPuesto, expresionesDePalabraEntera } from "./lib/job-search/sinonimos-puesto";\nexport { formasDeCiudad, quitarTildesComoLaBase } from "./lib/job-search/ciudad-busqueda";\nexport { ciudadParaBuscar } from "./lib/job-search/ofertas-parecidas";\n');
    // \m y \M de Postgres (principio y final de palabra), en JavaScript.
    const aJs = (e) => new RegExp(e.replace(/\\m/g, "(?<![\\p{L}\\p{N}_])(?=[\\p{L}\\p{N}_])").replace(/\\M/g, "(?<=[\\p{L}\\p{N}_])(?![\\p{L}\\p{N}_])"), "iu");
    const fallos = [];
    for (const puesto of ["camarero", "camarera", "limpieza", "enfermera", "conductor", "almacen", "operario", "mesero", "chofer", "vendedor", "cocinero", "electricista"]) {
      const v = m.expandirPuesto(puesto);
      const juntas = m.expresionesDePalabraEntera(v);
      const sueltas = m.expresionesDePalabraEntera(v, v.length);
      if (juntas.length > 16) fallos.push(`${puesto}: ${juntas.length} expresiones`);
      if (v.length <= 16 && juntas.join("|") !== sueltas.join("|")) fallos.push(`${puesto}: con 16 o menos ya no es una por variante`);
      const [rj, rs] = [juntas.map(aJs), sueltas.map(aJs)];
      const titulos = v.flatMap((x) => [`${x} (m/w/d)`, `SENIOR ${x.toUpperCase()}`, `${x}s y más`, `super${x}`, `Ayudante-${x}`])
        .concat(["Ingeniero de software", "Semiconductor engineer", "Barcelona centro"]);
      for (const t of titulos) if (rj.some((r) => r.test(t)) !== rs.some((r) => r.test(t))) fallos.push(`${puesto}: "${t}" cambia`);
    }
    const encuentra = (enLaBase, escrito) => m.formasDeCiudad(escrito).some((f) => m.quitarTildesComoLaBase(enLaBase).toLowerCase().includes(f.toLowerCase()));
    for (const [nombre, dio, quiere] of [
      ["CDMX", encuentra("Cuauhtémoc, Ciudad de México", "CDMX"), true],
      ["DF", encuentra("Miguel Hidalgo, Ciudad de México", "DF"), true],
      ["México D.F.", encuentra("Ciudad de México, México", "México D.F."), true],
      ["Distrito Federal", encuentra("Ciudad de México", "Distrito Federal"), true],
      ["Bogotá D.C.", encuentra("Bogotá DC", "Bogotá D.C."), true],
      ["Bogota DC", encuentra("Fontibón, Bogotá DC", "Bogota DC"), true],
      ["Madrid sigue igual", m.formasDeCiudad("Madrid").join("|"), "Madrid"],
      ["la ficha pública también", m.ciudadParaBuscar("cdmx"), "Ciudad de Mexico"],
    ]) if (dio !== quiere) fallos.push(`${nombre}: da ${dio}, debería ${quiere}`);
    fallos.slice(0, 8).forEach((f) => console.log(`     ↳ ${f}`));
    return fallos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 160)}`);
    return false;
  }
});

test("la búsqueda cruza ciudad y título, la descripción no se come las del título y las fichas públicas no saturan la base", async () => {
  const g = globalThis.__selloRend;
  try {
    const m = await compilarRendimiento("busca", 'export { GET } from "./app/api/jobs/search/route";\nexport { ofertasParecidas } from "./lib/job-search/ofertas-parecidas";\nexport { expandirPuesto } from "./lib/job-search/sinonimos-puesto";\n');
    const filas = (n) => Array.from({ length: n }, (_, i) => ({ id: `o${i}`, title: `Puesto ${i}`, company: `Empresa ${i}`, city: "Ciudad", total_encontrado: n }));
    const buscar = async (q) => {
      g.consultas = [];
      const res = await m.GET({ url: `https://buscaycurra.es/api/jobs/search?${q}&limit=20`, headers: new Headers() });
      return { res, cuerpo: await res.json(), sqls: g.consultas.map((c) => c.sql.replace(/\s+/g, " ").trim()), consultas: g.consultas };
    };
    const tramo = (sql, desde, hasta) => sql.slice(sql.indexOf(desde), sql.indexOf(hasta));
    const checks = {};

    g.espera = 0;
    g.responder = (sql) => (sql.includes("WITH cand") ? filas(20) : []);
    let r = await buscar("keyword=camarero&location=Madrid&country=ES");
    const principal = r.consultas.find((c) => c.sql.includes("WITH cand"));
    const sqlP = principal ? principal.sql.replace(/\s+/g, " ") : "";
    const expresiones = (principal?.params || []).filter((p) => typeof p === "string" && p.startsWith("\\m"));
    const variantes = m.expandirPuesto("camarero");
    checks["camarero: 16 expresiones como mucho y con sus 44 variantes"] = variantes.length > 32 && expresiones.length <= 16
      && variantes.every((v) => expresiones.some((e) => e.includes(v.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"))));
    checks["con ciudad, el país se mira fuera de las candidatas"] = !!principal && !tramo(sqlP, "WITH cand", "vale AS").includes('lower("country")')
      && tramo(sqlP, "vale AS", "pagina AS").includes('lower("country")');
    const iBegin = r.sqls.indexOf("BEGIN READ ONLY");
    checks["en transacción de solo lectura con 64 MB"] = iBegin >= 0 && r.sqls.includes("SET LOCAL work_mem = '64MB'") && iBegin < r.sqls.findIndex((s) => s.includes("WITH cand"));
    checks["el texto solo de las de la página, y el total de todas"] = /pagina AS \( SELECT v\.id, v\."scrapedAt", v\.enviable, t\.turno FROM vale v LEFT JOIN turnos t ON t\.id = v\.id ORDER BY .* LIMIT \$\d+ OFFSET \$\d+ \)/.test(sqlP)
      && sqlP.includes('FROM pagina p JOIN "JobListing" j') && r.cuerpo.total === 20 && r.cuerpo.ofertas?.length === 20;

    r = await buscar("keyword=camarero&country=ES");
    const p2 = (r.consultas.find((c) => c.sql.includes("WITH cand"))?.sql || "").replace(/\s+/g, " ");
    checks["sin ciudad, el país dentro (va por su índice)"] = tramo(p2, "WITH cand", "vale AS").includes('lower("country")');

    const cancelada = () => Object.assign(new Error("canceling statement due to statement timeout"), { code: "57014" });
    g.responder = (sql) => (sql.includes("WITH cand") ? (sql.includes("description ~*") ? cancelada() : filas(3)) : []);
    r = await buscar("keyword=mesero&country=MX");
    checks["la descripción no acaba en 5 s: salen las 3 del título"] = r.res.status === 200 && r.cuerpo.ofertas?.length === 3
      && r.sqls.includes("SET LOCAL statement_timeout = '5s'");
    r = await buscar("keyword=mesero&location=Guadalajara&country=MX");
    checks["y con ciudad no relee las descripciones en el respaldo"] = r.res.status === 200 && r.cuerpo.ofertas?.length === 3
      && !r.sqls.some((s) => s.startsWith("SELECT COUNT(*) FROM (SELECT 1"));
    g.responder = (sql) => (sql.includes("WITH cand") ? (sql.includes("description ~*") ? cancelada() : []) : []);
    r = await buscar("keyword=mesero&country=MX");
    checks["sin ninguna del título sigue siendo 'ha tardado', no 'no hay'"] = r.res.status === 503;

    g.responder = (sql) => (sql.includes("WITH cand") ? filas(3) : sql.includes("SELECT COUNT(*) FROM (SELECT 1") ? [{ count: "9" }] : []);
    r = await buscar("keyword=camarero&location=Tudela&country=ES");
    checks["el respaldo por ciudad cuenta hasta 9, no la ciudad entera"] = r.sqls.some((s) => s.startsWith("SELECT COUNT(*) FROM (SELECT 1") && s.includes("LIMIT 9"));

    // Fichas públicas.
    g.espera = 15; g.maxActivas = 0; g.consultas = []; g.puestoVacio = false;
    g.responder = (sql) => (sql.includes("WITH zona") ? [{ en_ciudad: 7, de_la_ciudad: [{ id: "c1", title: "Otra", company: null, city: "X", salary: null }] }]
      : g.puestoVacio ? [] : [{ id: "p1", title: "Camarero", company: "Bar", city: "X", salary: null, n: 4 }]);
    const ciudades = ["Gijon", "Oviedo", "Leon", "Burgos", "Soria", "Teruel", "Huesca", "Lleida", "Girona", "Tarragona", "Castellon", "Cuenca"];
    const varias = await Promise.all(ciudades.map((c) => m.ofertasParecidas("Camarero de sala", c)));
    checks["fichas: como mucho 3 consultas a la vez"] = g.maxActivas <= 3 && varias.every((p) => p?.ofertas.length === 1 && p.deEsePuesto === 4);
    checks["fichas: con ofertas del puesto no se lee la ciudad entera"] = !g.consultas.some((c) => c.sql.includes("WITH zona"));
    // Sin el BEGIN / SET LOCAL / COMMIT de cada consulta con tope.
    const reales = () => g.consultas.filter((c) => !/^(BEGIN|COMMIT|ROLLBACK|SET LOCAL)/.test(c.sql.trim()));
    g.consultas = [];
    await Promise.all(Array.from({ length: 10 }, () => m.ofertasParecidas("Camarero de sala", "Palencia")));
    checks["fichas: diez a la vez de lo mismo, una sola consulta"] = reales().length === 1;
    g.consultas = []; g.puestoVacio = true;
    const sinPuesto = await m.ofertasParecidas("Camarero de sala", "Tudela", { excluirId: "p1" });
    checks["fichas: sin nada del puesto, la ciudad (una consulta)"] = g.consultas.filter((c) => c.sql.includes("WITH zona")).length === 1
      && sinPuesto?.enLaCiudad === 7 && sinPuesto.deLaCiudad.length === 1;
    g.consultas = []; g.puestoVacio = false;
    await m.ofertasParecidas("Vendedor", "cdmx");
    checks["fichas: cdmx busca Ciudad de México"] = reales()[0]?.params?.[0] === "%Ciudad de Mexico%";

    // 27 nov 2026: 2.217 cortes de 15 s en 21 horas, porque lo que se cortaba
    // no se guardaba y la siguiente ficha lo repetía.
    g.consultas = []; g.memoria = new Map();
    g.responder = (sql) => (sql.includes("count(*) OVER()") ? cancelada() : []);
    const avisar = console.error; console.error = () => {};
    let primera, segunda, pagina, lanzadasTrasFallo;
    try {
      primera = await m.ofertasParecidas("Camarero de sala", "Lugo").then(() => "dio", () => "fallo");
      segunda = await m.ofertasParecidas("Camarero de sala", "Lugo").then(() => "dio", () => "fallo");
      lanzadasTrasFallo = reales().filter((c) => c.sql.includes("count(*) OVER()")).length;
      // La página /empleo/camarero/lugo es lo principal: lo intenta igual, con 15 s, y lo deja guardado.
      g.responder = (sql) => (sql.includes("count(*) OVER()") ? [{ id: "l1", title: "Camarero", company: "Bar", city: "Lugo", salary: null, n: 1 }] : []);
      const antes = reales().length;
      pagina = await m.ofertasParecidas("camarero", "Lugo", { limite: 50, principal: true }).then((r) => r?.ofertas?.length ?? -1, () => "fallo");
      const tercera = await m.ofertasParecidas("Camarero de sala", "Lugo").then((r) => r?.ofertas?.length ?? -1, () => "fallo");
      checks["la página de puesto y ciudad no hace caso del fallo, tiene 15 s y lo deja para las fichas"] = pagina === 1 && tercera === 1
        && reales().length === antes + 1 && g.consultas.some((c) => c.sql === "SET LOCAL statement_timeout = 15000")
        && leerFuente("app/empleo/[puesto]/[ciudad]/page.tsx").includes("{ limite: 50, principal: true }");
    } finally { console.error = avisar; g.memoria = null; }
    checks["fichas: cada consulta se corta a los 8 s"] = g.consultas.some((c) => c.sql === "SET LOCAL statement_timeout = 8000");
    checks["fichas: lo que se corta se apunta y la siguiente ficha no lo repite"] = primera === "fallo" && segunda === "fallo"
      && lanzadasTrasFallo === 1;
    // Los primeros avisos de producción: "ciudad" Deutschland y Bélgica, que es el país entero.
    g.consultas = [];
    const enPais = [await m.ofertasParecidas("Chef de cocina", "Deutschland"), await m.ofertasParecidas("Arbeider", "Bélgica")];
    checks["fichas: si la ciudad es un país, sin recuadro y sin consulta"] = enPais.every((p) => p === null) && reales().length === 0;
    // 3.500 consultas a la hora de rastreadores que vuelven cada día: se guarda un día.
    const fuenteParecidas = leerFuente("lib/job-search/ofertas-parecidas.ts");
    checks["fichas: lo calculado dura un día y el fallo medio"] = fuenteParecidas.includes("const DURACION = 24 * 3600;")
      && fuenteParecidas.includes("const DURACION_FALLO = 12 * 3600;");

    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar o falló: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    g.espera = 0;
  }
});

// ── LATINOAMÉRICA Y EL RESTO DEL MUNDO (5 nov 2026) ──────────────────────────
//
// Se comprueba con el código de verdad, compilado: ciudades que se llaman igual
// en varios países, los filtros del buscador en los idiomas de las ofertas,
// el país donde está la persona, Brasil como país y la vía del Mercosur.
test("Latinoamerica: Guadalajara, filtros en varios idiomas, donde estas y Brasil", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-latam-entrada.ts", salida = ".sello-latam.cjs";
  try {
    writeFileSync(entrada, [
      'export { paisDeCiudad } from "./lib/guzzi/ciudades-pais";',
      'export { coincideFiltro } from "./lib/job-search/filtros";',
      'export { expandirPuesto } from "./lib/job-search/sinonimos-puesto";',
      'export { paisDeZona, paisDeIdioma } from "./lib/origen/donde-estoy";',
      'export { detectarPais } from "./lib/guzzi/paises-detect";',
      'export { paisPorNombre, PAISES } from "./lib/paises";',
      'export { movilidadDe } from "./lib/origen/movilidad";',
      'export { plataformasPorPais, servicioEmpleoDe } from "./lib/cursos/plataformas";',
      'export { getPrimerosPasos } from "./lib/primeros-pasos";',
      'export { estiloDe } from "./lib/cv/por-pais";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const casos = [
      // La Guadalajara de un español es la suya; la de un mexicano, la de Jalisco.
      ["Guadalajara desde España", m.paisDeCiudad("Guadalajara", "ES"), "ES"],
      ["Guadalajara desde México", m.paisDeCiudad("Guadalajara", "MX"), "MX"],
      ["Vitoria desde España", m.paisDeCiudad("Vitoria-Gasteiz", "ES"), "ES"],
      ["Vitória desde Brasil", m.paisDeCiudad("Vitória", "BR"), "BR"],
      ["París sigue siendo Francia", m.paisDeCiudad("París", "ES"), "FR"],
      // Los filtros entienden las ofertas de fuera.
      ["parcial en inglés", m.coincideFiltro("parcial", "Retail Assistant Part-Time"), true],
      ["remoto en alemán", m.coincideFiltro("remoto", "Sachbearbeiter (m/w/d) Homeoffice"), true],
      ["sin experiencia en Brasil", m.coincideFiltro("sinExperiencia", "Jovem Aprendiz"), true],
      ["no confunde international", m.coincideFiltro("sinExperiencia", "International Sales"), false],
      ["PCD de Brasil", m.coincideFiltro("inclusiva", "Auxiliar - Vaga exclusiva PCD"), true],
      ["la frase legal de EE. UU. no cuenta", m.coincideFiltro("inclusiva", "without regard to disability"), false],
      // El español de México y el portugués de Brasil.
      ["mesero es camarero", m.expandirPuesto("mesero").includes("camarero"), true],
      ["camarero encuentra garçom", m.expandirPuesto("camarero").includes("garçom"), true],
      // Dónde está, sin preguntar.
      ["zona de Monterrey", m.paisDeZona("America/Monterrey"), "MX"],
      ["zona de Recife", m.paisDeZona("America/Recife"), "BR"],
      ["idioma pt-BR", m.paisDeIdioma("pt-BR"), "BR"],
      ["UTC no es nadie", m.paisDeZona("UTC"), null],
      // Brasil es país de la app y Brasília es una ciudad.
      ["Brasil por su nombre", m.paisPorNombre("Brasil"), "BR"],
      ["Brasil en una frase", m.detectarPais("quiero trabajar en Brasil")?.codigo, "br"],
      ["Brasília no es el país", m.detectarPais("camarero en Brasília"), null],
      ["Brasil con su moneda", m.PAISES.BR?.moneda, "BRL"],
      // La vía del Mercosur, solo para quien la tiene.
      ["argentino a Brasil", m.movilidadDe("AR", "BR").regimen, "acuerdo_regional"],
      ["español a Brasil", m.movilidadDe("ES", "BR").regimen, "visado_general"],
      ["venezolano a Brasil, sin inventar", m.movilidadDe("VE", "BR").regimen, "visado_general"],
      // Cada país con lo suyo.
      ["cursos de México", m.plataformasPorPais("MX").some(p => p.id === "capacitate-para-el-empleo"), true],
      ["cursos de Brasil", m.plataformasPorPais("BR").some(p => p.id === "escola-virtual-gov"), true],
      ["los de México no salen en España", m.plataformasPorPais("ES").some(p => p.id === "capacitate-para-el-empleo"), false],
      ["servicio de empleo de Brasil", !!m.servicioEmpleoDe("BR"), true],
      ["primeros pasos de México", !!m.getPrimerosPasos("MX"), true],
      ["primeros pasos de Brasil", !!m.getPrimerosPasos("BR"), true],
      ["CV de Brasil", m.estiloDe("BR")?.foto, "mejor_no"],
      // El resto de Latinoamérica: se sabe de qué país es la ciudad...
      ["Salamanca de Guanajuato desde México", m.paisDeCiudad("Salamanca, Guanajuato", "MX"), "MX"],
      ["Lima es Perú, aunque busques desde España", m.paisDeCiudad("Lima", "ES"), "PE"],
      ["Bogotá es Colombia", m.paisDeCiudad("Bogotá"), "CO"],
      ["Cuenca desde Ecuador", m.paisDeCiudad("Cuenca", "EC"), "EC"],
      ["Cuenca desde España", m.paisDeCiudad("Cuenca", "ES"), "ES"],
      // ...y a quien está allí se le da lo que tiene allí.
      ["bolsa de empleo de Perú", m.servicioEmpleoDe("PE")?.nombre, "Empleos Perú"],
      ["bolsa de empleo de Colombia", !!m.servicioEmpleoDe("CO"), true],
      ["Venezuela, sin inventar una bolsa", m.servicioEmpleoDe("VE"), undefined],
      ["cursos gratis de Chile", m.plataformasPorPais("CL").some(p => p.id === "sence-cursos-en-linea"), true],
      ["los de Chile no salen en Perú", m.plataformasPorPais("PE").some(p => p.id === "sence-cursos-en-linea"), false],
    ];
    const mal = casos.filter(([, dio, quiere]) => dio !== quiere);
    if (mal.length) console.log("      " + mal.map(([n, dio, quiere]) => `${n}: da ${dio}, deberia ${quiere}`).join(" · "));
    return mal.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// Los filtros del buscador ya no son palabras sueltas en español.
test("los filtros del buscador van por lib/job-search/filtros.ts, no por palabras en espanol", () => {
  const ruta = leerFuente("app/api/jobs/search/route.ts");
  return ruta.includes('regexFiltro("remoto")') && ruta.includes('regexFiltro("parcial")')
    && ruta.includes('regexFiltro("inclusiva")') && !ruta.includes('"%remoto%"') && !ruta.includes('"%parcial%"');
});

// Todo un país grande con un filtro (Reino Unido + parcial) se cortaba a los
// 15 s: para contar y barajar se leían del disco todas las que cumplían, con
// su descripción. Ahora se para en 1.001 y solo se lee el texto de la página,
// y la pantalla dice "más de 1.000" en vez de "1.000".
test("todo un pais con un filtro para en 1.000 y la pantalla dice 'mas de'", () => {
  const ruta = leerFuente("app/api/jobs/search/route.ts");
  const buscar = leerFuente("app/app/buscar/page.tsx");
  const tramo = ruta.slice(ruta.indexOf("const paisConFiltro"), ruta.indexOf("let dbResult"));
  return tramo.includes("!keyword && !cityParts")
    && tramo.includes(`BEGIN READ ONLY`) && tramo.includes(`SET LOCAL work_mem = '64MB'`)
    && /WITH cand AS MATERIALIZED \(\s*SELECT id, "scrapedAt" FROM "JobListing" WHERE \$\{whereClause\} LIMIT \$\{TOPE \+ 1\}/.test(tramo)
    && tramo.includes("LEFT(j.description, 300)")
    && tramo.includes('"database-pais-filtro-tope"')
    && buscar.includes('fuenteResultados === "database-pais-filtro-tope"');
});

// Guzzi sabe en qué país está la persona. Antes el chat no lo mandaba y
// buscaba siempre en España: "camarera en Lima" devolvía ofertas españolas.
test("Guzzi recibe el pais de la persona y no busca en Espana a quien esta fuera", () => {
  const chat = leerFuente("components/GusiChat.tsx");
  const ruta = leerFuente("app/api/gusi/chat/route.ts");
  return chat.includes("pais: dondeEstoy()")
    && ruta.includes("avisoPaisSinOfertas(paisBusqueda)")
    && ruta.includes("countryMap[isoCode] ?")
    && /\[A-Za-z\]\{2\}\$/.test(ruta);
});

// El buscador ya no empieza siempre en España, y los cursos son del país de cada uno.
test("el buscador y los cursos parten del pais donde esta la persona", () => {
  const buscar = leerFuente("app/app/buscar/page.tsx");
  const cursos = leerFuente("components/cursos/ListaCursos.tsx");
  return buscar.includes("dondeEstoy()") && buscar.includes("paisDeCiudad(finalUbicacion, paisParaBuscar)")
    && cursos.includes("<PaisCursos actual={pais} />")
    && leerFuente("app/cursos/page.tsx").includes("paisDelCatalogo(pais)");
});

// ── LAS TAREAS PROGRAMADAS VIVEN EN EL CRONTAB DEL VPS ─────────────────
//
// GitHub solo lanza calendarios programados desde la rama por defecto (main), y
// alli se desactivaron el 5 jul 2026. El centinela y el barrido de Adzuna se
// escribieron como workflows y no llegaron a ejecutarse nunca. Ahora son
// scripts del crontab, y su copia versionada tiene que decir que lo estan.
const crontabVps = leerFuente("scripts/vps/crontab.txt");
test("el centinela esta programado en el crontab del VPS", () =>
  crontabVps.includes("/root/centinela.sh"));
test("el barrido de Adzuna esta programado en el crontab del VPS", () =>
  crontabVps.includes("/root/sync-adzuna-barrido.sh"));
test("no vuelven los workflows que fingian tareas programadas", () =>
  !readdirSync(".github/workflows").some(n => n === "centinela.yml" || n === "sync-adzuna-barrido.yml"));

// Un centinela sin canal no avisa a nadie: el vigilante que ya habia solo
// escribia en /tmp/watchdog-alerts.log. Este tiene que mandar correo.
test("el centinela avisa por correo, no solo en un log", () => {
  const c = leerFuente("scripts/vps/centinela.sh");
  return c.includes("api.resend.com") && c.includes("ADMIN_EMAILS");
});

// Cloudflare, delante de la API de Resend, rechaza la identificacion por defecto
// de Python con un 403 "error code: 1010". El primer aviso del centinela no salio
// por eso: el canal de alertas existia, con clave buena y dominio verificado, y
// no funcionaba.
test("el centinela se identifica ante Resend (sin eso, 403 de Cloudflare)", () =>
  /"User-Agent"\s*:\s*"[^"]+"/.test(leerFuente("scripts/vps/centinela.sh")));

// ── GUZZI DESCUENTA SUS CONSULTAS DE UNA VEZ ──────────────────────────────
//
// trackGuzziQuery leia el contador, comparaba y escribia contador + 1. Entre la
// lectura y la escritura cabia otro mensaje: diez a la vez pasaban los diez el
// limite diario y llegaban al modelo. Ahora suma y comprueba en la base de
// datos en una sola operacion (consumir_consulta_guzzi, migracion 005). El
// metodo antiguo solo queda como respaldo si la funcion no responde, y tiene
// que ir DESPUES de intentarla.
test("Guzzi descuenta la consulta con la funcion atomica antes que leyendo y escribiendo", () => {
  const u = leerFuente("lib/usage-tracker.ts");
  const cuerpo = (u.split("export async function trackGuzziQuery")[1] || "").split("export async function")[0];
  const rpc = cuerpo.indexOf('rpc("consumir_consulta_guzzi"');
  const lectura = cuerpo.indexOf('.select("guzzi_consultas")');
  return rpc > -1 && cuerpo.includes("nuevo === null") && (lectura === -1 || rpc < lectura);
});

// ── LA APLICACION TIENE QUE LLEGAR A REDIS ────────────────────────────────
//
// El 22 sep 2026 Easypanel recreo Redis con otra IP. La aplicacion vivia en otra
// red de Docker y lo encontraba por una linea fija en /etc/hosts, que siguio
// apuntando a la IP vieja: cayeron a la vez la cola de envios de CV, la busqueda
// de empresas y de ETTs y los limites anti-abuso, sin ningun error visible.
const deploySrc = leerFuente("build-deploy.sh");
test("el despliegue conecta la aplicacion a la red de Redis", () =>
  /^docker network connect easypanel-buscaycurra buscaycurra-nextjs/m.test(deploySrc));
test("el despliegue comprueba que la aplicacion llega a Redis", () =>
  deploySrc.includes("r.ping()") && deploySrc.includes("NO LLEGA A REDIS"));
test("el centinela vigila que la aplicacion llega a Redis", () => {
  const c = leerFuente("app/api/admin/centinela/route.ts");
  return c.includes("la aplicacion llega a Redis") && c.includes("redis.ping()");
});

// ── LA CARTA DE LOS ENVIOS ─────────────────────────────────────────────────
//
// Auditoria del 29 sep 2026 sobre lo mas importante de la app, el envio de CV:
// la llamada que escribe la carta era la unica a gpt-oss sin reasoning_effort
// (puede devolver vacio), y si la IA devolvia "CARTA:" sin texto, `??` no lo
// sustituia y el CV salia con la carta en blanco.
test("la carta del envio no puede salir en blanco", () => {
  const p = leerFuente("lib/cv-sender/cv-personalizer.ts");
  return p.includes('reasoning_effort: "low"') &&
    // 26 nov 2026: entre medias puede ir la de respaldo de la presentación sin oferta; sigue con ||.
    /cartaMatch\?\.\[1\]\?\.trim\(\) \|\| (respaldo\?\.coverLetter \|\| )?generateGenericLetter/.test(p) &&
    !p.includes("cartaMatch?.[1]?.trim() ?? generateGenericLetter");
});

// ── LA CAMARA ──────────────────────────────────────────────────────────────
//
// Probado el 29 sep 2026 con fotos reales: el reconocimiento de la imagen
// acertaba siempre (Nike Air Max, Adidas, Font Vella, Zara), pero lo de despues
// estaba roto. Nike devolvia una tienda de deportes de Tudela, Font Vella una
// fuente de Girona, las "ofertas cerca de Tudela" eran de Berlin y Plymouth, las
// instrucciones obligaban al modelo a adivinar marcas, y el boton de "Enviar mi
// CV" no aparecia nunca despues de una foto.
// Desde el 16 oct 2026 lo que se hace con la foto está en lib/camara/analizar-foto.ts.
const camaraSrc = leerFuente("app/api/gusi/analyze-image/route.ts") + leerFuente("lib/camara/analizar-foto.ts");
const fichaSrc = leerFuente("lib/camara/ficha-marca.ts");
const chatSrc = leerFuente("components/GusiChat.tsx");

test("la camara no obliga a adivinar marcas", () => {
  const codigo = camaraSrc.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  return codigo.includes("NO adivines marcas") &&
    !/NUNCA pongas "MARCA: generico"|Prefiere estimar a rendirte/.test(codigo);
});

test("la camara no anuncia como cercanas ofertas de otro pais", () =>
  !camaraSrc.includes("async function searchJobsBySector") &&
  !camaraSrc.includes("async function searchJobsByCompanyOrSector") &&
  // Desde el 16 oct 2026 la consulta compara en minúsculas: lower(j.country) = $1.
  (camaraSrc.includes("country = $1") || camaraSrc.includes("lower(j.country) = $1")) &&
  fichaSrc.includes("(country = $2) AS en_pais"));

test("la ficha de la marca solo enseña webs que existen", () =>
  fichaSrc.includes("webExiste(texto(bruto.web_oficial))") &&
  fichaSrc.includes("webExiste(texto(bruto.portal_empleo))") &&
  fichaSrc.includes("res.status === 404"));

// Nike en Tudela devolvia Intersport y dos tiendas de deportes como "sus tiendas".
test("una tienda que vende la marca no se presenta como suya", () =>
  fichaSrc.includes("propias: todas.filter((t) => slug(t.empresa.nombre).includes(marcaNorm))") &&
  camaraSrc.includes("Tiendas cerca que venden"));

// Una foto de un Zara devolvia el Stradivarius de al lado: se cogia el primer
// resultado de "negocios cerca" sin mirar el nombre.
test("la fachada solo se da por buena si el nombre coincide", () =>
  camaraSrc.includes("function nombreCoincide") &&
  camaraSrc.includes("nearbyData.results?.find((r) => nombreCoincide(companyName") &&
  camaraSrc.includes("sitios.filter((s) => nombreCoincide(companyName, s.name))"));

test("despues de una foto aparece el boton de enviar el CV", () =>
  chatSrc.includes("addMsg(\"gusi\", data.reply, data.action, data.company") &&
  camaraSrc.includes("emailRrhh: p.email") &&
  camaraSrc.includes("company: lugarAEmpresaDelChat(lugar)"));

test("la app reduce la foto antes de mandarla", () =>
  chatSrc.includes("async function reducirFoto") &&
  chatSrc.includes("await reducirFoto(file, 1024"));

// ── EL PRIMER DIA DEL USUARIO ──────────────────────────────────────────────
//
// A 23 sep 2026: 122 registrados, 36 con CV subido y solo 6 personas habian
// mandado un CV en 30 dias. Los tres pasos del principio se calculan contra los
// datos de verdad (perfil, user_cvs, cv_sends) y NO contra una columna del tipo
// "onboarding_completado": una banderita se desincroniza del mundo real —borras
// tu CV y sigues "completado"— y acaba mintiendo en la pantalla que dice
// justamente lo que te falta.
test("los pasos del primer dia se miden con datos reales", () => {
  const p = leerFuente("lib/onboarding/primer-dia.ts");
  // Solo el codigo: el comentario de arriba nombra la banderita para explicar
  // por que NO se usa.
  const codigo = p.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  return codigo.includes("FROM user_cvs WHERE user_id") &&
    codigo.includes('from("cv_sends")') &&
    codigo.includes('select("ciudad")') &&
    // El CV puede estar en el editor o subido como PDF: se cuentan las dos.
    codigo.includes('storage.from("cvs")') &&
    !/onboarding_completado|primer_dia_hecho/.test(codigo);
});

// El correo de bienvenida prometia "mas de 148.000 ofertas activas en España"
// cuando habia 38.576: el numero se escribio a mano cuando era cierto y se quedo
// ahi. Ahora las cifras viven en lib/promesas.ts y el centinela las comprueba
// contra la base cada mañana.
test("los correos no prometen cifras escritas a mano", () => {
  const e = leerFuente("lib/email/smtp-sender.ts");
  const codigo = e.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
  const inventadas = codigo.match(/[0-9]{1,3}[.][0-9]{3}\s*ofertas/gi) || [];
  if (inventadas.length) console.log("      cifra escrita a mano: " + inventadas.join(", "));
  return codigo.includes("frasePromesaOfertas()") && inventadas.length === 0;
});
test("el centinela comprueba lo que prometemos", () => {
  const c = leerFuente("app/api/admin/centinela/route.ts");
  return c.includes("lo que prometemos por correo sigue siendo verdad") &&
    c.includes("reales >= OFERTAS_ESPANA");
});

// El formulario de registro pide la ciudad, y hasta el 23 sep 2026 se guardaba
// en user_contacts y en la alerta de empleo pero NUNCA en profiles.ciudad, que es
// de donde la leen el perfil, las recomendaciones y los pasos del principio. De
// 50 registros del ultimo mes, 49 figuraban "sin ciudad" habiendola escrito. Y a
// 69 de 123 cuentas no se les habia creado ni la ficha del perfil.
test("la ciudad del registro llega al perfil", () => {
  const w = leerFuente("lib/onboarding/dar-bienvenida.ts");
  return w.includes('.from("profiles")') &&
    w.includes("...(ciudad ? { ciudad } : {})") &&                          // ficha nueva, con ciudad
    w.includes("if (ciudad && !perfilActual.ciudad?.trim()) faltan.ciudad = ciudad") && // ficha vieja sin ciudad
    w.includes(".insert({") &&        // crea la ficha si no existia
    w.includes("maybeSingle()");      // y no falla cuando no hay fila
});

// Un recordatorio que se repite acaba en la carpeta de spam de todo el mundo, y
// uno que se da por enviado sin salir deja a esa persona sin recibirlo nunca,
// porque solo se manda una vez.
test("el recordatorio del primer dia se manda una sola vez y solo si sale", () => {
  const r = leerFuente("app/api/onboarding/recordatorios/route.ts");
  const e = leerFuente("lib/email/smtp-sender.ts");
  const posicionFallo = r.indexOf("if (!salio)");
  const posicionInsert = r.indexOf(".insert({");
  // Entre el fallo y el apunte tiene que haber un `continue`: si no, se anota
  // como avisado a quien no recibio el correo, y como solo se manda una vez,
  // esa persona se queda sin el para siempre.
  const entreMedias = posicionFallo > -1 && posicionInsert > posicionFallo
    ? r.slice(posicionFallo, posicionInsert)
    : "";
  return r.includes('const TIPO = "recordatorio_primer_dia"') &&
    r.includes('.eq("tipo", TIPO)') &&
    entreMedias.includes("continue;") &&
    e.includes("async function enviarCorreo") &&
    e.includes("return enviarCorreo(params.email");
});

// ── NINGUNA PANTALLA LLAMA A UNA RUTA QUE NO EXISTE ────────────────────────
//
// El 22 sep 2026, guardar una oferta desde una notificacion siempre fallaba: la
// pantalla llamaba a /api/jobs/save y /api/jobs/unsave, que no existen (es
// /api/jobs/guardar, con la accion en el cuerpo). Se comia un 404 y enseñaba un
// "No se pudo guardar la oferta" sin mas. Un fallo asi no lo ve ningun tipo ni
// ninguna compilacion: solo lo ve quien lo usa.
test("ninguna pantalla llama a una ruta de API que no existe", () => {
  const rutasApi = new Set();
  for (const rel of readdirSync("app/api", { recursive: true })) {
    const ruta = "app/api/" + String(rel).split("\\").join("/");
    if (ruta.endsWith("/route.ts")) rutasApi.add(ruta.replace(/^app/, "").replace(/\/route\.ts$/, ""));
  }
  const conParametro = [...rutasApi].filter((r) => r.includes("["));
  const existe = (r) =>
    rutasApi.has(r) ||
    conParametro.some((d) => new RegExp("^" + d.replace(/\[[^\]]+\]/g, "[^/]+") + "$").test(r));

  const fantasmas = [];
  for (const raiz of ["app", "components", "lib"]) {
    for (const rel of readdirSync(raiz, { recursive: true })) {
      const fichero = raiz + "/" + String(rel).split("\\").join("/");
      if (!/\.(ts|tsx)$/.test(fichero) || fichero.includes("/api/")) continue;
      for (const m of leerFuente(fichero).matchAll(/["'`](\/api\/[a-zA-Z0-9/_\-[\]$.{}]*)["'`]/g)) {
        const ruta = m[1].replace(/\/$/, "");
        // Las rutas que se arman con variables no se pueden comprobar aqui.
        if (ruta.includes("${") || ruta.includes("[")) continue;
        if (!existe(ruta)) fantasmas.push(ruta + " (en " + fichero + ")");
      }
    }
  }
  if (fantasmas.length) console.log("      rutas que no existen: " + [...new Set(fantasmas)].join(", "));
  return fantasmas.length === 0;
});

// ── FECHAS DEL FUTURO Y OFERTAS REPETIDAS ──────────────────────────────────
//
// Auditoria del 22 sep 2026: 5.511 ofertas fechadas hasta diciembre (el feed de
// DEVITJOBS las mandaba asi) se ponian las primeras en el buscador, que ordena
// por fecha. Y 23.237 grupos de ofertas repetidas pasaban enteros porque el
// filtro de duplicados comparaba el ENLACE, y cada fuente le pone el suyo: una
// ETT alemana salia 72 veces seguidas con el mismo puesto en el mismo pueblo.
test("las fechas de las fuentes nunca son del futuro", () => {
  const f = leerFuente("lib/job-search/free-global-apis.ts");
  return f.includes("export function fechaNoFutura") &&
    f.includes("fecha.getTime() > ahora.getTime()") &&
    f.includes("fechaNoFutura(o.fecha)");
});
test("el centinela vigila las fechas del futuro", () => {
  const c = leerFuente("app/api/admin/centinela/route.ts");
  return c.includes("ninguna oferta esta fechada en el futuro") &&
    c.includes(`"createdAt" > now() + interval '1 day'`);
});
test("el buscador no enseña la misma oferta varias veces", () => {
  const s = leerFuente("app/api/jobs/search/route.ts");
  return s.includes("${limpiar(j.title)}|${limpiar(j.company)}|${limpiar(j.city)}");
});

// ── NINGUN MODELO RETIRADO EN EL CODIGO ────────────────────────────────────
//
// Los proveedores retiran modelos y la API responde 404, pero nuestras llamadas
// devuelven null al fallar, asi que nada lo dice: el usuario recibe una respuesta
// peor o ninguna. Ya han caido: llama-3.3-70b-versatile (Groq, 16 ago),
// llama-3.1-8b-instant (Groq, busqueda semantica), gemini-1.5-flash y
// gemini-2.5-flash-lite (Google), y deepseek-chat (DeepSeek lo retiro el 24 jul
// 2026). Esta lista crece cada vez que cae otro. Solo mira los valores de
// model / MODELO_*, no los comentarios que cuentan la historia.
const MODELOS_RETIRADOS = ["llama-3.3-70b-versatile", "llama-3.1-8b-instant", "gemini-1.5-flash", "gemini-2.5-flash-lite", "deepseek-chat"];
test("ninguna llamada usa un modelo que el proveedor ya ha retirado", () => {
  const usos = [];
  for (const raiz of ["app", "lib"]) {
    for (const rel of readdirSync(raiz, { recursive: true })) {
      const ruta = raiz + "/" + String(rel).split("\\").join("/");
      if (!/\.(ts|tsx)$/.test(ruta)) continue;
      const src = leerFuente(ruta);
      for (const m of MODELOS_RETIRADOS) {
        const patron = new RegExp("(model\\s*:\\s*|MODELO[A-Z_]*\\s*=\\s*)[\"'`]" + m.replace(/\./g, "\\.") + "[\"'`]");
        if (patron.test(src)) usos.push(ruta + " -> " + m);
      }
    }
  }
  if (usos.length) console.log("      modelo retirado en: " + usos.join(", "));
  return usos.length === 0;
});

// ── ioredis SE IMPORTA ARRIBA, NO DENTRO DE LA FUNCION ─────────────────────
//
// Con `await import("ioredis")` dentro de un route, el paquete compilado devuelve
// un objeto sin constructor ("a is not a constructor"): el control de Redis del
// centinela daba fallo el 22 sep 2026 con Redis perfectamente vivo. En su forma
// normal (arriba del fichero) funciona, como en lib/places-quota.ts.
test("nadie carga ioredis dentro de una funcion", () => {
  const culpables = [];
  for (const raiz of ["app", "lib"]) {
    for (const rel of readdirSync(raiz, { recursive: true })) {
      const ruta = raiz + "/" + String(rel).split("\\").join("/");
      if (!/\.(ts|tsx)$/.test(ruta)) continue;
      // Solo codigo: los comentarios que cuentan este fallo mencionan la forma mala.
      const lineas = leerFuente(ruta).split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l));
      if (/import\s*\(\s*["'`]ioredis["'`]\s*\)/.test(lineas.join("\n"))) culpables.push(ruta);
    }
  }
  if (culpables.length) console.log("      import dinamico de ioredis en: " + culpables.join(", "));
  return culpables.length === 0;
});

// ── BUSCADOR DE ETTs ───────────────────────────────────────────────────────
//
// Probado el 22 sep 2026 contra Google: "Cabanillas" devolvia ETTs de Guadalajara
// (hay dos Cabanillas) y "Berlin" tres de cinco resultados en Barcelona, porque se
// preguntaba siempre en español. Ademas se guardaba en cache pero no se leia: cada
// busqueda de la misma ciudad volvia a pagar ~33 llamadas.
const ettSrc = leerFuente("app/api/ett/search/route.ts");
test("el buscador de ETTs mira la cache antes de pagar a Google", () =>
  ettSrc.indexOf("buscarEnCacheCerca(zona.lat") > -1 &&
  ettSrc.indexOf("buscarEnCacheCerca(zona.lat") < ettSrc.indexOf("buscarTextoSinDetalles(q"));
// La caché por cercanía necesita que cada ficha lleve dónde está; si se guardan
// sin coordenadas, la caché queda inservible y todo vuelve a pagarse.
test("las empresas se guardan con sus coordenadas", () => {
  const c = leerFuente("lib/empresas-cache.ts");
  return c.includes("lat = COALESCE(EXCLUDED.lat, empresas.lat)") &&
    c.includes("e.lat ?? null, e.lon ?? null") &&
    ettSrc.includes("lat: coordsPorId.get(gr.place_id)?.lat ?? null");
});
test("el buscador de ETTs situa la zona y descarta las lejanas", () =>
  ettSrc.includes("await situarZona(city)") &&
  ettSrc.includes("distanciaKm(zona") &&
  ettSrc.includes("c.km <= RADIO_CERCA_KM"));
// En un pueblo pequeño la consulta generica ("agencia de empleo Fustiñana")
// devuelve lo que sea: el ayuntamiento, una empresa de congelados, una de
// renovables. Solo la consulta especifica se acepta a ciegas.
test("el buscador de ETTs no cuela el ayuntamiento del pueblo", () =>
  ettSrc.includes("function nombreDeAgencia") &&
  ettSrc.includes("indice === 0 || nombreDeAgencia(sitio.name, terminos)") &&
  ettSrc.includes("seguras.length >= 5 ? seguras"));

// Situar el pueblo se hace con OpenStreetMap, que es gratis. La geocodificacion
// de Google no esta activada en el proyecto (REQUEST_DENIED el 22 sep 2026) y se
// paga aparte: si alguien invierte el orden, cada busqueda empieza pagando.
test("situar la zona empieza por OpenStreetMap, que no cuesta", () => {
  const g = leerFuente("lib/google-places.ts");
  const i = g.indexOf("export async function situarZona(");
  const cuerpo = g.slice(i, i + 900);
  return cuerpo.indexOf("situarZonaOSM(texto)") > -1 &&
    cuerpo.indexOf("situarZonaOSM(texto)") < cuerpo.indexOf("consumirCuotaPlaces");
});
test("el buscador de ETTs pregunta en el idioma del pais", () => {
  const t = leerFuente("lib/ett-terminos.ts");
  // Los 26 paises de la app tienen que estar: si se añade uno nuevo a
  // lib/paises.ts y no se le ponen sus palabras, esto lo dice.
  const codigos = [...leerFuente("lib/paises.ts").matchAll(/codigo: "([A-Z]{2})"/g)].map((m) => m[1]);
  const faltan = codigos.filter((c) => !new RegExp("^\\s*" + c + ":", "m").test(t));
  if (faltan.length) console.log("      paises sin terminos de ETT: " + faltan.join(", "));
  return ettSrc.includes("terminosEtt(zona?.paisCodigo)") &&
    t.includes("Zeitarbeitsfirma") && t.includes("uitzendbureau") && faltan.length === 0;
});

// ── NINGÚN DATO SALE A CHINA ───────────────────────────────────────────────
//
// DeepSeek (China) era respaldo de Guzzi, de las cartas y del enrutador de IA.
// Michel lo retiró el 23 oct 2026: que ningún dato de los usuarios salga a China.
// Si alguien lo vuelve a meter, aunque sea de respaldo, la política de privacidad
// dejaría de decir la verdad.
test("ningún dato sale a China: nada llama a DeepSeek", async () => {
  const { execFileSync } = await import("node:child_process");
  // git grep sin resultados sale con código 1: eso es lo bueno.
  let llamadas = "";
  try {
    llamadas = execFileSync("git", ["grep", "-nIE", "api\\.deepseek\\.com|DEEPSEEK_API_KEY", "--", "app", "lib", "components", "scripts", ":!scripts/sello-verificacion.mjs"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch { /* sin resultados */ }
  if (llamadas) console.log("     ↳ " + llamadas.split("\n").slice(0, 5).join("\n       "));
  return llamadas === "";
});

// El enrutador de IA ("Mejorar mi CV", carta y nota ATS) elegia DeepSeek por
// defecto y, si fallaba por algo que no fuera "limite diario", relanzaba el
// error. Con el 402 de falta de saldo, esas dos pantallas daban error 500 a
// todos los usuarios (comprobado en produccion el 29 sep 2026).
test("el enrutador de IA cae a la otra IA si la elegida falla por cualquier motivo", () => {
  const r = leerFuente("lib/ai/ai-router.ts");
  const bloqueCatch = r.slice(r.indexOf("} catch (error) {"), r.indexOf("// EJECUTOR DE TAREAS"));
  const soloLimites = /if\s*\(\s*mensaje === "GROQ_LIMIT_REACHED"/.test(bloqueCatch);
  return !soloLimites &&
    /for \(const fallback of alternativas\)[\s\S]*?ejecutarTareaConIA\(fallback/.test(bloqueCatch);
});

// 23 oct 2026, probando Guzzi en producción: "hazme una carta de presentación
// para Mercadona de reponedor" daba empresa "Mercadona de reponedor", ningún
// puesto, y Guzzi volvía a pedir los dos. Se prueba la expresión tal cual está
// en el chat con frases de verdad.
test("Guzzi saca empresa y puesto de 'carta para Mercadona de reponedor'", () => {
  const chat = leerFuente("app/api/gusi/chat/route.ts");
  const linea = chat.split("\n").find((l) => l.includes("const empMatch = message.match(")) || "";
  const re = new Function("return " + linea.slice(linea.indexOf("match(") + 6, linea.lastIndexOf(");")))();
  const casos = [
    ["hazme una carta de presentación para Mercadona de reponedor", "Mercadona", "reponedor"],
    ["carta para Leroy Merlin de dependiente", "Leroy Merlin", "dependiente"],
    ["carta de presentación para Mercadona", "Mercadona", undefined],
  ];
  const mal = casos.filter(([frase, empresa, puesto]) => { const m = frase.match(re); return !m || m[1] !== empresa || m[2] !== puesto; });
  mal.forEach(([frase]) => console.log(`     ↳ ${frase}: ${JSON.stringify(frase.match(re)?.slice(1, 3))}`));
  return mal.length === 0;
});

// ── LAS APPS TIENEN QUE PODER DAR LA UBICACIÓN (oct 2026) ─────────────────
//
// La cámara busca donde está el móvil, y sin ubicación, en la ciudad del perfil.
// Dentro de las apps nunca llegaba: faltaba declarar el permiso, y sin él el
// sistema lo deniega sin preguntar. Probado en producción con un perfil de Tudela
// y fotos de Pamplona: salía el "Cafe Iruña" de Sartaguda y el Mercadona de Tudela.
test("las apps de iPhone y Android declaran el permiso de ubicación que usa la cámara", () => {
  const manifiesto = leerFuente("android/app/src/main/AndroidManifest.xml");
  const codemagic = leerFuente("codemagic.yaml");
  return manifiesto.includes("android.permission.ACCESS_COARSE_LOCATION") && manifiesto.includes("android.permission.ACCESS_FINE_LOCATION")
    // Sin esto Google Play escondería la app a quien no tenga GPS.
    && /android\.hardware\.location\.gps" android:required="false"/.test(manifiesto)
    && /Add :NSLocationWhenInUseUsageDescription string/.test(codemagic)
    // "cap add ios" crea el proyecto con la 1.0, ya publicada: Apple no admite otra igual.
    && /Set :CFBundleShortVersionString \d+\.\d+\.\d+"/.test(codemagic)
    // npm ci sin esto acaba en ERESOLVE, y Codemagic pide las "Novedades" del idioma principal para enviar a Apple.
    && codemagic.includes("script: npm ci --legacy-peer-deps")
    // Sin esto, el altool de Xcode 26 no encuentra la app y la subida a Apple falla (error 19).
    && /APP_STORE_CONNECT_ALTOOL_ADDITIONAL_ARGUMENTS: "--apple-id \d+"/.test(codemagic)
    && JSON.parse(leerFuente("release_notes.json")).some((n) => n.language === "es-ES" && n.text);
});

// ── LA FOTO, MÁS LIGERA (3 nov 2026) ──────────────────────────────────────
//
// Medido en producción: de 5 a 7 s por foto, unos 4 de ellos leyéndola. El modelo
// reduce una foto de móvil a 1024x768 de todas formas, así que subirla a 1280 era
// mandar más para lo mismo; y la ciudad del perfil se buscaba después de leerla.
test("la foto sube a 1024 px y la ciudad se busca mientras se lee", () => {
  const chat = leerFuente("components/GusiChat.tsx");
  const ruta = leerFuente("app/api/gusi/analyze-image/route.ts");
  const layout = leerFuente("app/layout.tsx");
  const meta = layout.slice(layout.indexOf("export const metadata"), layout.indexOf("export const viewport"));
  return chat.includes("reducirFoto(file, 1024, 0.82)")
    && ruta.indexOf("const ciudadEnCamino") > 0 && ruta.indexOf("const ciudadEnCamino") < ruta.indexOf("await leerFoto(")
    && ruta.includes("ciudadUsuario: await ciudadEnCamino")
    // 78.390 avisos en un día por tenerlo en metadata: va en viewport.
    && !meta.includes("themeColor") && layout.slice(layout.indexOf("export const viewport")).includes('themeColor: "#0f1117"');
});

// El 3 nov 2026, la primera foto tras un despliegue: OpenAI contestó un 520 y la
// persona leyó "No se pudo leer la imagen". Un fallo pasajero se reintenta una vez.
test("la lectura de la foto reintenta una vez si OpenAI falla de paso", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-leerfoto.cjs";
  const fetchReal = globalThis.fetch;
  try {
    execFileSync("npx", ["esbuild", "lib/camara/analizar-foto.ts", "--bundle", "--format=cjs", "--platform=node",
      "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const c = await import(`../${salida}?${Date.now()}`);
    const bien = () => new Response(JSON.stringify({ choices: [{ message: { content: '{"tipo":"negocio","nombre":"Mercadona"}' } }] }), { status: 200 });
    const conRespuestas = async (respuestas) => {
      let n = 0;
      globalThis.fetch = async () => { const r = respuestas[n++]; if (r instanceof Error) throw r; return typeof r === "function" ? r() : r; };
      const errores = console.error; console.error = () => {};
      try { return { foto: await c.leerFoto("AAAA", "clave"), llamadas: n }; } finally { console.error = errores; }
    };
    const pasajero = await conRespuestas([new Response("<!DOCTYPE html>", { status: 520 }), bien]);
    const red = await conRespuestas([new TypeError("fetch failed"), bien]);
    const clave = await conRespuestas([new Response("bad key", { status: 401 }), bien]);
    const dosVeces = await conRespuestas([new Response("x", { status: 503 }), new Response("x", { status: 503 }), bien]);
    const ok = pasajero.foto?.nombre === "Mercadona" && pasajero.llamadas === 2
      && red.foto?.nombre === "Mercadona"
      && clave.foto === null && clave.llamadas === 1
      && dosVeces.foto === null && dosVeces.llamadas === 2;
    if (!ok) console.log("    ", JSON.stringify({ pasajero, red, clave, dosVeces }).slice(0, 300));
    return ok;
  } finally {
    globalThis.fetch = fetchReal;
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
});

// ── REBOTES Y EMPRESA EQUIVOCADA (1 nov 2026) ─────────────────────────────
//
// La semana llegó al 4,0 % de rebotes, el límite de Resend. De 19 CVs a direcciones
// genéricas rebotaron 11, y de 18 a otras, 1. Además la empresa se buscaba solo por
// el nombre: "Clober" acabó en un club de golf británico y Adecco en adecco.de.
test("con los rebotes altos se frena lo deducido, y la empresa se busca en la ciudad de la oferta", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-freno-entrada.ts", salida = ".sello-freno.cjs";
  try {
    writeFileSync(entrada, 'export { esDireccionGenerica, UMBRAL_FRENO_REBOTES } from "./lib/cv-sender/direccion-generica";\nexport { ciudadParaBuscarEmpresa, esLaMismaEmpresa } from "./lib/job-search/ciudad-oferta";\nexport { rebotesDeLaSemana } from "./lib/centinela/limites-correo";\nexport { sugerenciaCorreo } from "./lib/auth/sugerencia-correo";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const ahora = new Date().toISOString();
    const viejo = new Date(Date.now() - 9 * 864e5).toISOString();
    const r = m.rebotesDeLaSemana([
      { to: ["a@x.es"], created_at: ahora, last_event: "bounced" }, { to: ["b@x.es"], created_at: ahora, last_event: "delivered" },
      { to: ["bounced@resend.dev"], created_at: ahora, last_event: "bounced" }, { to: ["c@x.es"], created_at: viejo, last_event: "bounced" },
    ]);
    const ds = leerFuente("lib/cv-sender/direccion-segura.ts");
    const motivo = ds.slice(ds.indexOf("export async function motivoParaNoEnviar"));
    const reg = leerFuente("app/auth/registro/page.tsx");
    const sh = leerFuente("scripts/vps/sync-adzuna-barrido.sh");
    const cent = leerFuente("app/api/admin/centinela/route.ts");
    const checks = {
      "reconoce lo genérico": m.esDireccionGenerica("empleo@x.es") && m.esDireccionGenerica("INFO@x.es") && m.esDireccionGenerica("rrhh@x.es") && !m.esDireccionGenerica("ana.garcia@x.es") && !m.esDireccionGenerica("info.madrid@x.es"),
      "frena al mismo 3 % en que avisa el centinela": m.UMBRAL_FRENO_REBOTES === 3 && leerFuente("lib/cv-sender/freno-rebotes.ts").includes("UMBRAL_FRENO_REBOTES"),
      "cuenta solo la semana y sin las pruebas de Resend": r.rebotes === 1 && r.total === 2 && r.pct === 50,
      // 26 nov 2026: lo que ya llegó sale antes de preguntar al buzón y antes del freno.
      // 30 nov 2026: las genéricas solo con el buzón confirmado, y con el freno ni eso.
      "el freno solo mira lo genérico y respeta lo que ya llegó": /if \(await direccionQueYaLlego\(email\)\) return null;[\s\S]*esDireccionGenerica\(email\) && !\(await correoConfirmado\(email\)\) && \(buzon !== "existe" \|\| await frenoDeRebotesActivo\(\)\)/.test(motivo),
      "ciudad limpia para buscar": m.ciudadParaBuscarEmpresa("Madrid, Comunidad de Madrid") === "Madrid" && m.ciudadParaBuscarEmpresa("Vitoria-Gasteiz (Álava)") === "Vitoria-Gasteiz",
      "sin ciudad si no es un sitio": m.ciudadParaBuscarEmpresa("España") === undefined && m.ciudadParaBuscarEmpresa("Remoto") === undefined && m.ciudadParaBuscarEmpresa("") === undefined && m.ciudadParaBuscarEmpresa(undefined) === undefined,
      "las pantallas de ofertas pasan la ciudad": ["components/JobCard.tsx", "components/ChatSendPanel.tsx", "components/GusiChat.tsx", "app/app/ofertas/[id]/OfertaDetalleClient.tsx"].every((f) => leerFuente(f).includes("ciudadParaBuscarEmpresa(") && leerFuente(f).includes("deOferta: true")),
      // Casos reales del 1 nov 2026, probados contra Google en producción.
      "lo parecido no vale": !m.esLaMismaEmpresa("Clober", "The Clover House", "thecloverhouse.es") && !m.esLaMismaEmpresa("Fastrack", "Fast Track T4 - Aeropuerto de Adolfo Suárez Madrid-Barajas (MAD)", "aena.es"),
      "la misma empresa sí": m.esLaMismaEmpresa("Adecco", "Adecco Staffing", "adecco.com") && m.esLaMismaEmpresa("Universidad de Deusto.", "Universidad de Deusto", "deusto.es")
        && m.esLaMismaEmpresa("HOFFMAN", "Hoffmann Group", "hoffmann-group.com") && m.esLaMismaEmpresa("Catalonia Hotels & Resorts", "Catalonia Gran Hotel", "cataloniahotels.com") && m.esLaMismaEmpresa("Café Bar Gaucho S.L.", "Cafe Bar Gaucho", null),
      "la ruta filtra y sin ciudad no busca": /deOferta && name && !city/.test(leerFuente("app/api/company/extract/route.ts")) && leerFuente("app/api/company/extract/route.ts").includes("empresas: soloLaMisma(empresas)"),
      "salarios: si Eurostat falla no se escribe nada y ningún país se pierde": !leerFuente("scripts/sync-minimum-wages.mjs").includes("Usando datos anteriores") && leerFuente("scripts/sync-minimum-wages.mjs").includes("datosPrevios.paises || {}") && leerFuente("scripts/sync-minimum-wages.mjs").includes("currency=NAC") && JSON.parse(leerFuente("public/data/salarios-minimos.json")).paises.PL.moneda === "PLN",
      "la espera entre correos no cuenta como registro cortado": reg.indexOf("segundos") > 0 && reg.indexOf("segundos") < reg.indexOf('fetch("/api/auth/registro-cortado"'),
      "el registro para una vez si el correo parece mal escrito": /sugerido && correoAvisado !== /.test(reg) && m.sugerenciaCorreo("ma@gmails.com") === "ma@gmail.com",
      "el barrido repite al final los países que no trajeron nada": sh.includes("REPETIR") && sh.includes("barrer_pais"),
      "el centinela avisa si España se queda sin barrido": cent.includes("el barrido de Adzuna trae ofertas de España") && cent.includes("ADZUNA_ES"),
    };
    const fallos = Object.entries(checks).filter(([, ok]) => !ok).map(([n]) => n);
    if (fallos.length) console.log("    fallan:", fallos.join(" | "));
    return fallos.length === 0;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* ya no está */ } }
  }
});

// ── CORREOS DEDUCIDOS DE OTRA EMPRESA U OTRO PAÍS (3 nov 2026) ────────────
//
// El proceso nocturno adivinaba la web por el nombre, en cualquier país, y copiaba
// el correo a todas las ofertas con ese nombre. En ofertas de España: Amazon con
// amazon.de, Santander con telepizza.es, Maersk con vpn.com. Casos reales.
test("un correo deducido de otra empresa u otro país no se ofrece, y el extractor busca por país", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-correo-oferta.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/job-search/correo-oferta.ts", "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const { correoCreibleParaOferta: vale } = await import(`../${salida}?${Date.now()}`);
    const worker = leerFuente("scripts/vps/extract-emails-worker.js");
    const sh = leerFuente("scripts/vps/extract-emails-fast.sh");
    const prop = leerFuente("scripts/vps/propagar-emails.sql");
    const checks = {
      "otro país no": !vale("empleo@amazon.de", "Amazon", "es") && !vale("rrhh@leroy-merlin.fr", "Leroy Merlin España", "es") && !vale("a@yahoo.co.in", "Glintt Global", "es"),
      "otra empresa no": !vale("info@telepizza.es", "Santander", "es") && !vale("x@vpn.com", "A.P. Moller - Maersk", "es") && !vale("info@alsglobal.com", "Alsa Grupo", "es") && !vale("info@kia.com", "Kiabi España", "es") && !vale("info@comunidad.com", "Comunidad Autónoma de la Región de Murcia", "es")
        && !vale("info@banco.com", "Banco Santander SA", "es") && !vale("info@fundacion.com", "Fundacion Juan XXIII", "es") && !vale("info@otis.edu", "OTIS", "es"),
      "la suya sí": vale("info@amazon.com", "Amazon Spain Services, S.L.U.", "es") && vale("empleo@gruascarter.com", "Asistencias Carter", "es") && vale("rrhh@elcorteingles.es", "El Corte Inglés", "es")
        && vale("x@bbva.com", "Banco Bilbao Vizcaya Argentaria", "es") && vale("info@tudela.es", "Ayuntamiento de Tudela", "es") && vale("jobs@acme.co.uk", "Acme Ltd", "uk") && vale("x@amazon.de", "Amazon", "de"),
      "un buzón de cualquiera no se juzga por el nombre": vale("barpepe@gmail.com", "Bar Pepe", "es"),
      "lo que escribió la empresa en la oferta vale siempre": vale("rrhh@otra.de", "Lo que sea", "es", "alta"),
      "sin correo, nada": !vale("", "Amazon", "es") && !vale(null, "Amazon", "es"),
      "la búsqueda, la ficha, para ti y au pair lo comprueban": ["app/api/jobs/search/route.ts", "app/app/ofertas/[id]/page.tsx", "lib/job-search/ofertas-para-ti.ts", "app/api/au-pair/ofertas/route.ts", "app/api/jobs/detail/route.ts"].every((f) => leerFuente(f).includes("correoParaElCv(") && leerFuente(f).includes("enviableSql(")) && leerFuente("lib/job-search/correo-enviable.ts").includes("o.enviable === true && correoCreibleParaOferta(") && leerFuente("app/api/au-pair/agencias/route.ts").includes("correoCreibleParaOferta("),
      "el extractor prueba solo los dominios del país": worker.includes("guessTlds(country)") && !/'de', 'fr', 'es', 'it', 'se'/.test(worker),
      "el extractor solo acepta correos del propio dominio y que pasen la comprobación de la app": worker.includes("if (!suyos.length) return null") && worker.includes("correoCreibleParaOferta(email, name, country, null)"),
      "la web tiene que nombrar a la empresa": worker.includes("nombraALaEmpresa(html, name)"),
      "el correo encontrado va solo a las ofertas de ese país": worker.includes("AND lower(country) = '${safeCountry.toLowerCase()}'") && sh.includes("GROUP BY company, lower(country)"),
      "la propagación no cruza países": prop.includes("lower(j.country) = m.pais"),
    };
    const fallos = Object.entries(checks).filter(([, ok]) => !ok).map(([n]) => n);
    if (fallos.length) console.log("    fallan:", fallos.join(" | "));
    return fallos.length === 0;
  } finally {
    try { unlinkSync(salida); } catch { /* ya no está */ }
  }
});

// ── ENCAJAS AQUÍ / TE DARÍA VENTAJA (3 nov 2026, idea de Michel) ──────────
//
// La foto decía qué negocio era y la oferta qué pedía, pero ninguna decía qué
// tenía que ver con el CV de quien miraba. Sin IA: puestos de aquí contra los
// suyos, y el curso que piden para ellos y su CV no nombra.
test("Guzzi dice si encajas y qué te daría ventaja, en la foto y en la oferta, sin inventar", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-encaje.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/guzzi/consejo-encaje.ts", "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const { encajeConPuestos, textoEncaje } = await import(`../${salida}?${Date.now()}`);
    const camarera = { subtitulo: "Camarera", experiencia: [{ puesto: "Camarera de sala", empresa: "Bar La Parada" }, { puesto: "Reponedora", empresa: "Eroski" }] };
    const conCarne = { ...camarera, formacion: [{ titulo: "Manipulador de alimentos" }] };
    const informatico = { subtitulo: "Desarrollador web", experiencia: [{ puesto: "Programador", empresa: "Acme" }] };
    const super_ = ["reponedor", "cajero", "carnicero"];
    const a = encajeConPuestos(camarera, super_);
    const b = encajeConPuestos(conCarne, ["camarero", "cocinero"]);
    const c = encajeConPuestos(informatico, ["reponedor", "cajero"]);
    const ruta = leerFuente("app/api/gusi/analyze-image/route.ts");
    const checks = {
      "encaja por lo que ha trabajado, con dónde": a.encaja[0]?.suyo === "Reponedora" && a.encaja[0]?.empresa === "Eroski" && /has trabajado de reponedora en Eroski/.test(textoEncaje(a, super_, true)),
      "el curso que piden y su CV no nombra": a.curso?.slug === "manipulador-alimentos" && textoEncaje(a, super_, true).includes("[Dónde sacarlo](/app/formacion/manipulador-alimentos)"),
      "no se le recomienda lo que ya tiene": b.encaja.length === 1 && b.curso === null,
      "sin nada en común no se le inventa experiencia": c.encaja.length === 0 && /en tu CV no aparece/.test(textoEncaje(c, ["reponedor", "cajero"], true)) && !/Encajas/.test(textoEncaje(c, ["reponedor", "cajero"], true)),
      "sin CV, que lo suba": /Si subes tu CV/.test(textoEncaje(null, ["camarero"], false)) && encajeConPuestos(null, ["camarero"]) === null,
      "sin puestos, nada": textoEncaje(encajeConPuestos(camarera, []), [], true) === "",
      "la foto lo añade sin esperar más: el CV se pide mientras se lee": ruta.indexOf("const cvEnCamino") > 0 && ruta.indexOf("const cvEnCamino") < ruta.indexOf("await leerFoto(") && ruta.includes("ACCIONES_CON_CONSEJO.has("),
      "la ficha de la oferta lo enseña": leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx").includes("encajeConPuestos(cvDatos, [oferta.titulo]"),
    };
    const fallos = Object.entries(checks).filter(([, ok]) => !ok).map(([n]) => n);
    if (fallos.length) console.log("    fallan:", fallos.join(" | "));
    return fallos.length === 0;
  } finally {
    try { unlinkSync(salida); } catch { /* ya no está */ }
  }
});

// ── REFERENCIAS QUE CONFIRMA QUIEN LAS FIRMÓ (3 nov 2026) ──────────────────
//
// Las empresas ven qué candidatos tienen una carta de recomendación confirmada
// por quien la firmó. Solo vale el correo de esa empresa (un Gmail lo abre
// cualquiera), abrir el enlace no contesta (los antivirus del correo lo abren
// solos), el premio tiene tope aunque se quiten cartas, y todo se borra con la
// cuenta. Nada de faltas ni notas de empresas: eso no se guarda en ningún sitio.
test("las referencias las confirma quien firmó, desde el correo de su empresa, con tope y borrado", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-referencias.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/referencias/referencias.ts", "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json",
      "--external:pg", "--external:@supabase/supabase-js", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const antes = process.env.ALERTS_SECRET;
    process.env.ALERTS_SECRET = "secreto-de-prueba";
    const m = await import(`../${salida}?${Date.now()}`);
    const enlace = m.enlaceReferencia("abc123") || "";
    const t = new URL(enlace).searchParams.get("t") || "";
    const firmaBien = m.firmaReferenciaValida("abc123", t) && !m.firmaReferenciaValida("otra", t)
      && !m.firmaReferenciaValida("abc123", t.slice(0, -1) + (t.endsWith("A") ? "B" : "A")) && !m.firmaReferenciaValida("abc123", "");
    if (antes === undefined) delete process.env.ALERTS_SECRET; else process.env.ALERTS_SECRET = antes;
    const confirmar = leerFuente("app/api/referencias/confirmar/route.ts");
    const [soloGet] = confirmar.split("export async function POST");
    const lib = leerFuente("lib/referencias/referencias.ts");
    const borrado = leerFuente("lib/cuenta/borrar-datos.ts");
    const correo = leerFuente("lib/email/smtp-sender.ts");
    const correoFirmante = correo.slice(correo.indexOf("export async function sendReferenciaConfirmarEmail"), correo.indexOf("// ─── Email para cambiar la contraseña"));
    const checks = {
      "vale el correo de la empresa": m.correoDeEmpresaValido("rrhh@barlaplaza.es", "Bar La Plaza") && m.correoDeEmpresaValido("ana.lopez@grupohotusa.com", "Grupo Hotusa"),
      "no vale un Gmail ni un Hotmail": !m.correoDeEmpresaValido("ana@gmail.com", "Bar La Plaza") && !m.correoDeEmpresaValido("ana@hotmail.es", "Hotel Ribera"),
      "no vale el de otra empresa": !m.correoDeEmpresaValido("ana@telepizza.es", "Santander") && !m.correoDeEmpresaValido("jefe@banco.com", "Banco Santander"),
      "no vale lo que no es un correo": !m.correoDeEmpresaValido("barlaplaza.es", "Bar La Plaza"),
      "el enlace va firmado y la firma no vale para otra carta": firmaBien
        && enlace.startsWith("https://buscaycurra.es/api/referencias/confirmar?r=abc123&t=") && t.length === 32,
      "abrir el enlace no contesta: solo el botón": !soloGet.includes("responderReferencia(") && confirmar.includes('method="post"'),
      "premio de 5 envíos, como mucho 2 cartas, contado donde no se borra": m.ENVIOS_POR_REFERENCIA === 5 && m.REFERENCIAS_CON_PREMIO === 2
        && lib.includes("FROM premios_gastados WHERE user_id = $1 AND clave LIKE 'premio-referencia:%'") && lib.includes("pg_advisory_xact_lock"),
      "no se escribe sin fin a la misma persona": lib.includes("Ya le escribimos a ese correo hace poco") && m.PETICIONES_EN_30_DIAS === 3,
      "si no la reconoce, la carta se borra": lib.includes("SET carta_ruta = NULL") && confirmar.includes('res.estado === "rechazada" && res.cartaRuta'),
      "se borra con la cuenta": borrado.includes('referencia_laboral: "user_id"') && borrado.includes('referencia_peticion: "user_id"'),
      // 21 nov 2026: salen antes por la puntuación, donde la carta confirmada es lo que más pesa (lib/empresas/reglas.ts).
      "las empresas lo ven y salen antes": leerFuente("lib/empresas/candidatos.ts").includes("b.puntuacion.total - a.puntuacion.total")
        && /const cartas = \(refs >= 1 \? 30 : 0\)/.test(leerFuente("lib/empresas/reglas.ts"))
        && leerFuente("app/empresas/candidatos/page.tsx").includes("Referencia verificada")
        && leerFuente("app/talento/[id]/page.tsx").includes("r.carta_publica && r.carta_ruta"),
      "el correo de quien firma no se enseña": !leerFuente("app/talento/[id]/page.tsx").includes("r.email"),
      "a quien firma se le escribe una vez, de usted, y se le dice qué se guarda": /Solo le escribimos esto una vez/.test(correoFirmante)
        && /Guardamos su nombre, su cargo, este correo y su respuesta/.test(correoFirmante) && !correoFirmante.includes("privacidad@"),
      "nada de faltas ni bajas": !/falta|asistencia|baja médica|absentismo/i.test(lib.replace(/\/\*\*[\s\S]*?\*\//, "")),
      "la política de privacidad lo cuenta": leerFuente("app/privacidad/page.tsx").includes("Tus referencias, si subes alguna:"),
      "está en el editor del CV": leerFuente("app/app/curriculum/Content.tsx").includes("<TusReferencias token={token} />"),
    };
    const fallos = Object.entries(checks).filter(([, ok]) => !ok).map(([n]) => n);
    if (fallos.length) console.log("    fallan:", fallos.join(" | "));
    return fallos.length === 0;
  } finally {
    try { unlinkSync(salida); } catch { /* ya no está */ }
  }
});

// ── LA ENTREVISTA DE CADA EMPRESA (3 nov 2026; de verdad desde el 23 nov) ───
//
// La empresa pone sus preguntas e invita a un candidato visible. Desde el 23
// nov 2026 (Michel: «no es una simulación: la empresa la manda para que hagan la
// entrevista desde la aplicación») el candidato la hace de verdad: contesta,
// puede rehacer antes de mandar y la manda una vez. No ve lo que la empresa
// espera oír ni ninguna nota, y ninguna IA interviene: la nota de 0 a 100 la
// pone una persona de la empresa marcando puntos. Crearla cuesta poco: las
// preguntas del sector salen escritas y «qué esperas oír» es opcional.
test("la entrevista de cada empresa: de verdad, sin IA, y la nota la pone una persona", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, existsSync } = await import("node:fs");
  const s1 = ".sello-entrevista-empresa.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/entrevistas/empresa.ts", "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json",
      "--external:pg", `--outfile=${s1}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const e = await import(`../${s1}?${Date.now()}`);
    const preguntas = [{ texto: "¿Cómo atiendes una queja?", puntos: ["Pide disculpas", "Ofrece una solución"] }, { texto: "¿Por qué aquí?", puntos: ["Conoce la empresa", "Disponibilidad", "Experiencia"] }];
    const sinPuntos = e.validarPreguntas([{ texto: "¿Qué tal llevas los turnos de noche?", puntos: [] }]);
    const lista = leerFuente("app/api/entrevistas/empresa/route.ts");
    const enviar = leerFuente("app/api/entrevistas/empresa/enviar/route.ts");
    const candidato = leerFuente("app/app/entrevistas/empresa/[id]/page.tsx");
    const empresa = leerFuente("app/empresas/entrevistas/page.tsx");
    const lib = leerFuente("lib/entrevistas/empresa.ts");
    const borrado = leerFuente("lib/cuenta/borrar-datos.ts");
    const checks = {
      "una pregunta sin «qué esperas oír» vale y se valora con un sí o un no": sinPuntos.ok && sinPuntos.preguntas[0].puntos.join() === e.PUNTO_SIN_ESCRIBIR,
      "de más o ninguna no valen": !e.validarPreguntas(Array.from({ length: 9 }, () => ({ texto: "x", puntos: ["y"] }))).ok
        && e.validarPreguntas(preguntas).ok && !e.validarPreguntas([]).ok,
      "ni en lo que se espera oír se cuela una pregunta prohibida": !e.validarPreguntas([{ texto: "¿Cómo te organizas?", puntos: ["Dice si tiene hijos"] }]).ok,
      "la nota de la empresa sale de sus marcas": e.notaDeMarcas(preguntas, [[true, false], [true, true, false]])?.nota === 60
        && e.notaDeMarcas(preguntas, [[true], [true, true, false]]) === null && e.notaDeMarcas(preguntas, [[1, "si"], [true, true, true]])?.nota === 60,
      "ninguna IA en la entrevista de empresa": !existsSync("app/api/entrevistas/empresa/comprobar/route.ts") && !existsSync("lib/entrevistas/puntos.ts")
        && !candidato.includes("/comprobar") && !/groq|openai/i.test(enviar + lib),
      "el candidato no ve lo que la empresa espera oír": lista.includes("preguntas: i.preguntas.map((p) => ({ texto: p.texto }))") && !/\.puntos/.test(candidato),
      "se manda una vez, sin nota": enviar.includes("if (inv.enviada_en) return") && !/cubiertos|nota/.test(enviar.split("export async function POST")[1] || "x"),
      // 17 dic 2026: con un doble clic, dos peticiones a la vez pasaban la comprobación de arriba.
      "ni con un doble clic se manda dos veces": /WHERE id = \$1 AND user_id = \$2 AND enviada_en IS NULL/.test(lib)
        && enviar.includes("if (!(await mandarRespuestas(inv.id, userId, respuestas)))"),
      "el candidato sabe que la valora una persona": candidato.includes("La lee y la valora una persona de la empresa"),
      "la empresa pone la nota ella": leerFuente("app/api/empresas/entrevistas/marcar/route.ts").includes("notaDeMarcas(inv.preguntas, body.marcas)")
        && empresa.includes("La nota la pones tú"),
      "solo invita una empresa verificada y solo a quien es visible": /const cuenta = await cuentaEmpresa\(usuario\)[\s\S]{0,80}if \(!cuenta\)/.test(leerFuente("app/api/empresas/entrevistas/invitar/route.ts"))
        && lib.includes("visible_empresas = true"),
      "a la empresa se le avisa de no preguntar lo que discrimina": /Nada de edad, origen, religión, salud, embarazo o hijos/.test(empresa),
      "las preguntas del sector salen ya marcadas": empresa.includes("PLANTILLAS[sector].map(deSugerencia)"),
      "desde la ficha de un candidato se crea la entrevista y queda invitado": leerFuente("components/empresas/InvitarEntrevista.tsx").includes("/empresas/entrevistas?nueva=1&invitar=")
        && empresa.includes('q.get("invitar")') && empresa.includes('fetch("/api/empresas/entrevistas/invitar"'),
      "el aviso de respuestas abre esas respuestas": enviar.includes("/empresas/entrevistas?ver="),
      "las que faltan por hacer salen en Inicio": leerFuente("app/app/bienvenida/BienvenidaClient.tsx").includes("<InvitacionesEmpresa soloPendientes />"),
      "se borra con la cuenta, sea candidato o empresa": borrado.includes('entrevista_empresa: "user_id", entrevista_invitacion: "user_id"') && borrado.includes("DELETE FROM entrevista_invitacion WHERE empresa_id = $1"),
      "la política de privacidad lo cuenta": leerFuente("app/privacidad/page.tsx").includes("Si una empresa te invita a su entrevista:")
        && leerFuente("app/privacidad/page.tsx").includes("Ninguna IA valora tus respuestas"),
    };
    const fallos = Object.entries(checks).filter(([, ok]) => !ok).map(([n]) => n);
    if (fallos.length) console.log("    fallan:", fallos.join(" | "));
    return fallos.length === 0;
  } finally {
    try { unlinkSync(s1); } catch { /* ya no está */ }
  }
});

// ── EL ÁREA DE CONTRATACIÓN, CON EL DISEÑO DE LA APP (23 nov 2026) ─────────
//
// Michel: «las casillas son muy simples, no tienen nada que ver con la otra
// interfaz; que no sea un montón de letras». Candidatos, Entrevistas, Equipo,
// Alta y la ficha del candidato van en el marco común (turquesa, con pestañas)
// y, con la sesión abierta, con la barra de la app.
test("el área de contratación va dentro de la app y con su diseño", () => {
  const nav = leerFuente("components/AppNavWrapper.tsx");
  const paginas = ["app/empresas/candidatos/page.tsx", "app/empresas/entrevistas/page.tsx", "app/empresas/equipo/page.tsx", "app/empresas/alta/page.tsx", "app/talento/[id]/page.tsx"];
  const sinMarco = paginas.filter((p) => !leerFuente(p).includes("MarcoContratacion"));
  const conCabeceraPropia = paginas.filter((p) => /<header className="sticky top-0/.test(leerFuente(p)));
  const checks = {
    [`sin el marco común: ${sinMarco.join(", ")}`]: sinMarco.length === 0,
    [`con su cabecera de antes: ${conCabeceraPropia.join(", ")}`]: conCabeceraPropia.length === 0,
    "la barra de la app sale en estas pantallas, solo con sesión": /const RUTAS_EMPRESA = \["\/empresas\/candidatos", "\/empresas\/entrevistas", "\/empresas\/equipo", "\/empresas\/alta", "\/empresas\/publicar", "\/talento"\]/.test(nav)
      && nav.includes('const enApp = pathname.startsWith("/app") || (enAreaEmpresa && !!userId);'),
    "las pestañas llevan a las tres partes": ["/empresas/candidatos", "/empresas/entrevistas", "/empresas/equipo"].every((r) => leerFuente("components/empresas/AreaContratacion.tsx").includes(`href: "${r}"`)),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// ── EL PLAN EMPRESA, POR PERSONAS Y CON CUPO (4 nov 2026) ──────────────────
//
// Era una sola cuenta con una contraseña: varios departamentos podían
// compartirla y abrir todos los contactos que quisieran por 49,99 €/mes. Ahora
// cada persona entra con su cuenta (la titular la añade por su correo, que
// tiene que estar confirmado), y el cupo del mes es de la empresa: candidatos
// abiertos e invitaciones. Los números son provisionales y viven en un sitio.
test("el Plan Empresa va por personas y el cupo del mes es de la empresa", () => {
  const cuenta = leerFuente("lib/empresas/cuenta.ts");
  const api = leerFuente("app/api/empresas/candidatos/route.ts");
  const talento = leerFuente("app/talento/[id]/page.tsx");
  const equipo = leerFuente("app/api/empresas/equipo/route.ts");
  const entrevistas = leerFuente("lib/entrevistas/empresa.ts");
  const borrado = leerFuente("lib/cuenta/borrar-datos.ts");
  const empresas = leerFuente("app/empresas/page.tsx");
  const enlacePrecargado = /<Link href=\{`\/talento\//;
  const checks = {
    "los números salen de un solo sitio": /export const LIMITES_EMPRESA = \{[\s\S]*usuarios:[\s\S]*candidatosMes:[\s\S]*invitacionesMes:/.test(leerFuente("lib/plan-limits.ts")),
    // 21 nov 2026: la titular es una empresa verificada y activa, no quien paga el plan.
    "del equipo, solo con el correo confirmado y mientras la empresa siga verificada": cuenta.indexOf("if (!u.confirmado) return null;") > 0
      && cuenta.indexOf("if (!u.confirmado) return null;") < cuenta.indexOf("FROM empresa_miembro WHERE email")
      && /const suya = await alcanceDe\(m\.empresa_id\);\s*if \(!suya \|\| /.test(cuenta),
    "no se pasa de las personas del plan": cuenta.includes("1 + ya.length >= LIMITES_EMPRESA.usuarios"),
    "solo quien paga añade o quita personas": (equipo.match(/if \(!q\.cuenta\.titular\) return error/g) || []).length === 2,
    "la lista no da el contacto de quien no se ha abierto": api.includes("email: abierto ?") && api.includes("telefono: abierto ?") && !/email: esEmpresa \?/.test(api),
    "abrir un CV nuevo gasta cupo, y uno ya abierto no": talento.includes("await abrirCandidato(cuenta.empresaId, id)")
      && cuenta.includes("if ((await yaAbiertos(empresaId, [candidatoId])).has(candidatoId))"),
    "el cupo se cuenta con la empresa bloqueada": cuenta.includes("pg_advisory_xact_lock") && cuenta.includes("if (r.n >= maximo)"),
    "no se gasta plaza en un CV que no se puede enseñar": talento.indexOf("if (!ficha) return noDisponible;") > 0
      && talento.indexOf("if (!ficha) return noDisponible;") < talento.indexOf("await abrirCandidato(")
      && leerFuente("lib/empresas/candidatos.ts").includes("uc.visible_empresas = true"),
    "los enlaces al CV no se precargan (gastarían cupo)": !enlacePrecargado.test(leerFuente("app/empresas/candidatos/page.tsx"))
      && !enlacePrecargado.test(leerFuente("app/empresas/entrevistas/page.tsx")),
    "las invitaciones también tienen cupo al mes": entrevistas.includes("(await invitacionesDelMes(empresaId)) >= LIMITES_EMPRESA.invitacionesMes"),
    "todo va a nombre de la empresa, entre quien entre": leerFuente("app/api/empresas/entrevistas/route.ts").includes(": cuenta.empresaId;")
      && leerFuente("app/api/empresas/entrevistas/invitar/route.ts").includes("const empresaId = cuenta.empresaId;")
      && leerFuente("app/api/empresas/entrevistas/marcar/route.ts").includes("const empresaId = cuenta.empresaId;"),
    "borrar la cuenta limpia el equipo y lo abierto": borrado.includes("DELETE FROM empresa_candidato_abierto WHERE empresa_id = $1 OR candidato_id = $1")
      && borrado.includes("DELETE FROM empresa_miembro WHERE empresa_id = $1") && borrado.includes("DELETE FROM empresa_miembro WHERE email = $1"),
    "las páginas y la privacidad lo cuentan": empresas.includes("¿Pueden usarlo varias personas de mi empresa?") && !empresas.includes("sin límite de candidatos")
      && leerFuente("app/privacidad/page.tsx").includes("Si tu empresa te da acceso a su cuenta:"),
  };
  const fallos = Object.entries(checks).filter(([, ok]) => !ok).map(([n]) => n);
  if (fallos.length) console.log("    fallan:", fallos.join(" | "));
  return fallos.length === 0;
});

// ── EL SIMULADOR DE ENTREVISTAS POR VOZ EN IPHONE (31 oct 2026) ───────────
//
// El plugin de voz necesita las dos claves. Sin la de reconocimiento, Apple rechazó
// la compilación 23 (ITMS-90683) y iOS cierra la app al pedir el permiso. El Info.plist
// real lo escribe codemagic.yaml, que decía que el micrófono era para "grabar vídeo".
test("el iPhone explica el micrófono y el reconocimiento de voz del simulador de entrevistas", () => {
  const codemagic = leerFuente("codemagic.yaml");
  return /Add :NSSpeechRecognitionUsageDescription string '[^']*entrevistas[^']*'/.test(codemagic)
    && /Add :NSMicrophoneUsageDescription string '[^']*entrevistas[^']*'/.test(codemagic);
});

// ── DE DÓNDE VIENE LA GENTE (23 oct 2026) ──────────────────────────────────
//
// De 248 cuentas, de 190 no se sabía por qué canal llegaron. Ahora se apunta al
// registrarse: lo que contestan, de qué web venían y si es la app o la web. Sin
// cookies ni nada guardado en el navegador (la política lo dice así), y con las
// referencias que mandan de verdad Google, Instagram o la app de Google.
test("de dónde viene cada registro: sin cookies, con la pregunta y bien clasificado", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-llegada.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/origen/llegada.ts", "--bundle", "--format=cjs", "--platform=node",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const { clasificarLlegada } = await import(`../${salida}?${Date.now()}`);
    const casos = [
      [["https://www.google.com/", "", ""], "google"],
      [["https://www.google.es/", "", ""], "google"],
      [["android-app://com.google.android.googlequicksearchbox/", "", ""], "google"],
      [["https://l.instagram.com/", "", ""], "instagram"],
      [["https://play.google.com/store/apps", "", ""], "google play"],
      [["https://www.tiktok.com/", "", ""], "tiktok"],
      [["", "Instagram", "Bio"], "instagram"],
      [["https://buscaycurra.es/precios", "", ""], "directo"],
      [["", "", ""], "directo"],
      [["https://www.diariodenavarra.es/noticia", "", ""], "diariodenavarra.es"],
    ];
    const mal = casos.filter(([args, esperado]) => clasificarLlegada(...args).llegoDe !== esperado);
    mal.forEach(([args, esperado]) => console.log(`     ↳ ${JSON.stringify(args)}: ${clasificarLlegada(...args).llegoDe} (debía ser ${esperado})`));
    const llegada = leerFuente("lib/origen/llegada.ts");
    const reg = leerFuente("app/auth/registro/page.tsx");
    const checks = {
      "sin almacenamiento en el navegador": !/localStorage|sessionStorage|document\.cookie/.test(llegada),
      "la campaña del enlace se guarda": clasificarLlegada("", "Instagram", "Bio").campana === "bio",
      "el registro guarda pregunta, web y plataforma": reg.includes('htmlFor="conocio"') && reg.includes("...(conocio ? { conocio } : {})")
        && reg.includes("llego_de: llegada.llegoDe") && reg.includes("plataforma: plataforma()"),
      "se apunta al llegar a cualquier página": leerFuente("app/layout.tsx").includes("<ApuntarLlegada />"),
      "la política de privacidad lo cuenta": leerFuente("app/privacidad/page.tsx").includes("Cómo nos conociste:"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return mal.length === 0 && malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    try { unlinkSync(salida); } catch { /* no estaba */ }
  }
});

// El contador del escritorio de Michel y el resumen de cada mañana: personas
// reales (sin cuentas de prueba), un canal por persona y con clave de solo lectura.
test("el contador y el resumen diario cuentan personas reales y piden clave", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-personas.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/metricas/personas.ts", "--bundle", "--format=cjs", "--platform=node",
      "--external:@supabase/supabase-js", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const { canalDe, esCuentaDePrueba } = await import(`../${salida}?${Date.now()}`);
    const casos = [
      [{ conocio: "charla", llego_de: "google" }, "En una charla o un curso"],
      [{ llego_de: "instagram" }, "Instagram"],
      [{ conocio: "instagram", llego_de: "reels", campana: "2d3d" }, "Reels · 2d3d"],
      [{ llego_de: "reels" }, "Reels"],
      [{ llego_de: "directo", campana: "2d3d", plataforma: "web" }, "Directo"],
      [{ llego_de: "directo", origen: "oferta:abc123" }, "Ficha de una oferta"],
      [{ llego_de: "directo", plataforma: "ios" }, "App de iPhone"],
      [{ llego_de: "directo", plataforma: "web" }, "Directo"],
      [{}, "Sin dato"],
    ];
    const mal = casos.filter(([meta, esperado]) => canalDe(meta) !== esperado);
    mal.forEach(([meta, esperado]) => console.log(`     ↳ ${JSON.stringify(meta)}: ${canalDe(meta)} (debía ser ${esperado})`));
    const contador = leerFuente("app/api/admin/contador/route.ts");
    const resumen = leerFuente("app/api/admin/resumen-diario/route.ts");
    const checks = {
      "cuentas de prueba fuera": esCuentaDePrueba("delivered+qa@resend.dev") && esCuentaDePrueba("demo@buscaycurra.es")
        && esCuentaDePrueba("audit3@gmail.com") && !esCuentaDePrueba("lucia.perez@gmail.com"),
      "el contador pide su clave": contador.includes('secretIguales(req.headers.get("x-contador"), claveContador())') && contador.includes("status: 401"),
      "el resumen pide el secreto del servidor": resumen.includes('secretIguales(req.headers.get("x-sync-secret"), process.env.ADMIN_SECRET)'),
      "sale cada mañana después del centinela": /\n40 7 \* \* \* .*resumen-diario\.sh/.test(leerFuente("scripts/vps/crontab.txt")),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return mal.length === 0 && malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    try { unlinkSync(salida); } catch { /* no estaba */ }
  }
});

// ── EL REGISTRO NO PUEDE PERDER LO QUE ESCRIBE LA PERSONA ─────────────────
//
// El formulario llamaba a /api/auth/welcome sin sesion (con la confirmacion por
// correo aun no la hay) y se quedaba en un 401. A 29 sep 2026: de 14 registros
// desde el 23 sep, 12 habian escrito su ciudad, 2 la tenian guardada, y ninguno
// tenia alerta ni correo de bienvenida. Ahora la llama la pagina de
// confirmacion con la sesion ya abierta, y el servidor lee los datos de la
// cuenta y la hace una sola vez.
test("la bienvenida se hace al confirmar el correo, con sesion y una sola vez", () => {
  const cb = leerFuente("app/auth/callback/page.tsx");
  const w = leerFuente("lib/onboarding/dar-bienvenida.ts");
  const reg = leerFuente("app/auth/registro/page.tsx");
  const ayuda = leerFuente("lib/onboarding/pedir-bienvenida.ts");
  return /pedirBienvenida\(sesion\?\.access_token\)/.test(cb) &&
    /fetch\("\/api\/auth\/welcome"[\s\S]{0,200}Authorization: `Bearer \$\{accessToken\}`/.test(ayuda) &&
    !w.includes("email y nombre requeridos") &&
    /cuerpo\.ciudad \|\| meta\.ciudad/.test(w) &&
    /if \(cuenta\.app_metadata\?\.bienvenida_en\)/.test(w) &&
    /ref: referralCode/.test(reg.slice(reg.indexOf("auth.signUp"), reg.indexOf("auth.signUp") + 600));
});

// El enlace de confirmacion es PKCE y solo funciona en el navegador donde te
// registraste. Registrarse en la app y abrir el correo en Gmail (otro
// navegador) daba "Algo no fue bien: el enlace no es valido" con la cuenta YA
// confirmada, y sin bienvenida: 2 de las 10 cuentas de la semana (3 oct 2026,
// reproducido con un registro real). Ahora se dice que esta confirmada, y la
// bienvenida se pide tambien al entrar con la contrasena.
test("confirmar el correo en otro navegador no da error y la bienvenida llega al entrar", () => {
  const cb = leerFuente("app/auth/callback/page.tsx");
  const login = leerFuente("app/auth/login/page.tsx");
  const trasCanje = cb.slice(cb.indexOf("exchangeCodeForSession(code)"), cb.indexOf("exchangeCodeForSession(code)") + 3000);
  return /if \(error && !yaHaySesion\) \{[\s\S]*?setEstado\("confirmada"\)/.test(trasCanje) &&
    !/setEstado\("error"\);\s*setMensaje\("El enlace de confirmación no es válido o ha expirado\."\);\s*return;\s*\}\s*\/\/ Flujo implícito/.test(cb) &&
    /supabase\.auth\.setSession\(\{/.test(cb) &&                               // el hash #access_token se recoge
    /pedirBienvenida\(entrada\.session\?\.access_token\)/.test(login);
});

// ── LAS PAGINAS QUE RASTREA GOOGLE NO PUEDEN DAR ERROR ─────────────────────
//
// /trabajar-en/{pais}/{oficio} son 156 de las 196 URLs del mapa del sitio y
// daban error 500 (30 sep 2026): OR entre fuente y ciudades, y el oficio buscado
// tambien en la descripcion, sin indice posible. Se agotaban los 15 s.
test("las paginas trabajar-en/pais/oficio usan indice y no revientan", () => {
  const p = leerFuente("app/trabajar-en/[pais]/[keyword]/page.tsx");
  return /LOWER\(country\) = \$1/.test(p) && /"title" ILIKE \$2/.test(p) &&
    !/"description" ILIKE/.test(p) &&
    /\} catch \(e\) \{\s*console\.error\(`\[trabajar-en\]/.test(p);
});

// El 30 sep 2026 un 503 suelto de Adzuna en la primera pagina dejo a Espana
// con 0 ofertas en el barrido diario (los otros 14 paises trajeron 33.385).
test("el barrido de Adzuna reintenta los fallos pasajeros (5xx, red)", () => {
  const w = leerFuente("lib/job-search/sync-worker.ts");
  const barrer = w.slice(w.indexOf("export async function barrerAdzuna"), w.indexOf("export async function syncAdzunaCountry"));
  return /for \(let intento = 1; lote\.length === 0 && intento <= 2 && \/HTTP 5\\d\\d\|error de red\/\.test/.test(barrer) &&
    /lote = await fetchAdzunaPagina\(countryCode, pagina/.test(barrer.slice(barrer.indexOf("intento++"))) ;
});

// ── LOS TRES FALLOS DEL CV QUE CONTO MICHEL (2 oct 2026) ───────────────────
//
// 1. Descargar el CV abria una pagina con {"error":"No autorizado"}.
// 2. Pedirle a Guzzi editar el CV acababa hablando de ofertas de carretillero.
// 3. "Mejorar con IA" no cambiaba nada a la vista y no se guardaba.
test("el enlace del PDF del movil no exige sesion (la abre el navegador del sistema)", () => {
  const r = leerFuente("app/api/cv/pdf-template/route.ts");
  const get = r.slice(r.indexOf("export async function GET"));
  // El camino del movil vive en UN solo sitio, y las dos pantallas que bajan
  // el CV lo usan: antes cada una tenia el suyo y las dos fallaban.
  const ayuda = leerFuente("lib/cv-generator/descargar-pdf.ts");
  const pantallas = ["app/app/curriculum/Content.tsx", "app/app/curriculum/guardados/page.tsx"];
  const vida = Number((r.match(/const SEGUNDOS_VIDA = (\d+)/) || [])[1] || 0);
  return !/getUserId/.test(get) &&                              // window.open no lleva sesion
    /\^\[\\w-\]\+:\[a-f0-9\]\{32\}\$/.test(get) &&              // el azar del enlace es lo que protege
    // NO de un solo uso: el telefono pide el mismo PDF mas de una vez (gestor
    // de descargas de Android, "Guardar en Archivos" del iPhone) y la segunda
    // peticion se llevaba un error con nombre de PDF que se abria vacio.
    !/r\.del\(/.test(get) && vida >= 600 &&
    // y si caduca, una pagina que se entienda, no {"error":...}
    !/NextResponse\.json\(/.test(get) && /paginaDeAviso\(/.test(get) &&
    ayuda.includes("if (esNativo()) {") &&                      // y vale para iOS y Android
    pantallas.every((f) => leerFuente(f).includes("await descargarCVComoPDF(")) &&
    pantallas.every((f) => /if \(fallo\) setError\(fallo\)/.test(leerFuente(f)));
});

// 20 nov 2026, Michel: "no descarga los curriculos". En Android el PDF se abria
// DENTRO de la app (el servidor lo registraba con "; wv)") y el visor interno de
// Android no ensena PDF: no pasaba nada. Tiene que ir a otro dominio para que la
// app lo mande a Chrome; en el iPhone sigue igual porque alli si se ve.
test("en Android el PDF del CV se abre fuera de la app (en Chrome)", () => {
  const ayuda = leerFuente("lib/cv-generator/descargar-pdf.ts");
  const dominio = (ayuda.match(/const DOMINIO_FUERA_DE_LA_APP = "([^"]+)"/) || [])[1] || "";
  const appUrl = (leerFuente("capacitor.config.ts").match(/url: "([^"]+)"/) || [])[1] || "";
  const host = (u) => { try { return new URL(u).host; } catch { return ""; } };
  return !!dominio && host(dominio) !== host(appUrl) &&          // si fuera el mismo, se quedaria dentro
    host(dominio).endsWith(host(appUrl)) &&                      // y es nuestro (www redirige al de siempre)
    /if \(plataforma\(\) === "android"\) \{\s*window\.location\.href = `\$\{DOMINIO_FUERA_DE_LA_APP\}\$\{ruta\}`/.test(ayuda) &&
    /window\.open\(ruta, "_blank"\)/.test(ayuda);               // el iPhone, como estaba
});

// 20 nov 2026, Michel: en Android "rayas grises arriba y espacios en blanco".
// Desde Android 15 Capacitor deja libres las franjas de las barras del sistema
// y alli se veia el fondo por defecto del tema. Tienen que ser del fondo de la
// app (el mismo que capacitor.config.ts) y los iconos de la barra, blancos.
test("en Android las franjas de las barras son del fondo de la app, con iconos blancos", () => {
  const estilos = leerFuente("android/app/src/main/res/values/styles.xml");
  const colores = leerFuente("android/app/src/main/res/values/colors.xml");
  const cap = leerFuente("capacitor.config.ts");
  const tema = estilos.slice(estilos.indexOf('name="AppTheme.NoActionBar"'), estilos.indexOf('name="AppTheme.NoActionBarLaunch"'));
  const fondo = ((colores.match(/name="fondo_app">(#[0-9a-fA-F]{6})</) || [])[1] || "").toLowerCase();
  const fondoAndroid = ((cap.match(/android: \{[\s\S]*?backgroundColor: "(#[0-9a-fA-F]{6})"/) || [])[1] || "").toLowerCase();
  return !!fondo && fondo === fondoAndroid &&
    /name="android:windowBackground">@color\/fondo_app</.test(tema) &&
    /name="android:windowLightStatusBar">false</.test(tema) &&
    /name="android:enforceNavigationBarContrast"[^>]*>false</.test(tema) &&
    /SystemBars: \{\s*style: "DARK"/.test(cap);
});

// 20 nov 2026, Michel, del CV: "se mueve solo", "lo del traductor no sale el
// espanol" y "tiene como un parpadeo raro". Medido en un movil: la vista previa
// se recargaba entera con cada letra (en blanco un instante y vuelta arriba);
// "Guardado" entraba y salia de la fila de botones en cada autoguardado (tambien
// nada mas abrir); el bloque de subir PDF cambiaba de sitio al cruzar el 50 %
// escribiendo; y el traductor no tenia el espanol, que necesita quien escribe el
// CV en portugues o lo sube en ingles.
test("el CV no se mueve ni parpadea al escribir, y se puede traducir al espanol", () => {
  const pantalla = leerFuente("app/app/curriculum/Content.tsx");
  const vista = leerFuente("components/cv/VistaPreviaEnVivo.tsx");
  const ruta = leerFuente("app/api/cv/traducir/route.ts");
  const idiomas = leerFuente("lib/cv-generator/idiomas-cv.ts");
  const traducir = leerFuente("lib/cv-generator/traducir.ts");
  const fallos = Object.entries({
    "la vista previa se recarga con cada letra": !(/<VistaPreviaEnVivo\s+html=\{previewHTML\}/.test(pantalla) &&
      /srcDoc=\{primero\}/.test(vista) && /doc\.write\(h\)/.test(vista) && /scrollTo\(x, y\)/.test(vista)),
    "Guardado mueve la fila de botones": /\{guardado && \(/.test(pantalla) || !/visibility: guardado \? "visible" : "hidden"/.test(pantalla),
    "el bloque de subir PDF salta al cruzar el 50 %": /pct (<|>=) 50 && bloqueSubirPDF/.test(pantalla) || !/subirArribaRef\.current === null && cvCargado/.test(pantalla),
    "el traductor no ofrece el espanol": !(/\{ codigo: "es", nombre: "Español" \}/.test(idiomas) && /DESTINOS_TRADUCCION\.map\(/.test(pantalla) &&
      !/idioma === "es"\)/.test(ruta) && /es: "Spanish"/.test(traducir)),
  }).filter(([, mal]) => mal).map(([que]) => que);
  if (fallos.length) console.log("     ↳ " + fallos.join("; "));
  return fallos.length === 0;
});

// ── EL CV QUE SE VE ES EL QUE SE DESCARGA, SE GUARDA Y SE ENVIA ────────────
//
// Habia tres conversiones distintas de los datos del formulario al CV, y el
// autoguardado metia los datos en bruto en la columna "html": la pantalla de
// CVs guardados descargaba un PDF con {"nombre":...} (los 52 CV guardados
// estaban asi), y el CV que recibia la empresa salia en otro orden, con la
// fila en blanco del formulario y un "Espanol 100 %" que nadie habia puesto.
test("una sola conversion del formulario al CV, en todas partes", () => {
  const editor = leerFuente("app/app/curriculum/Content.tsx");
  const guardados = leerFuente("app/app/curriculum/guardados/page.tsx");
  const worker = leerFuente("lib/cv-sender/worker.ts");
  const fnEditor = editor.slice(editor.indexOf("function formToCVDataDe"), editor.indexOf("function formToCVDataDe") + 300);
  return /return normalizar\(/.test(fnEditor) &&
    /function formToCVDataRaw\(\): CVData \{\s*return formToCVDataDe\(form\);/.test(editor) &&
    /generarCV\(normalizar\(datos\)\)/.test(guardados) &&
    /normalizar\(rawData\)/.test(worker) &&
    // el autoguardado guarda el CV montado, no los datos en bruto
    !/cvText: JSON\.stringify\(cvData\)/.test(editor);
});

// Y la columna "html" la monta EL SERVIDOR: la subida del CV por Guzzi tambien
// mandaba JSON.stringify(datos), el mismo fallo por otra puerta. Asi ninguna
// pantalla, de ahora o futura, puede volver a guardar texto en bruto.
test("el CV guardado lo monta el servidor desde los datos", async () => {
  const gusiCv = leerFuente("app/api/gusi/cv/route.ts");
  const guardar = leerFuente("app/api/cv/guardar/route.ts");
  const post = gusiCv.slice(gusiCv.indexOf("export async function POST"), gusiCv.indexOf("export async function DELETE"));
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-htmlcv.cjs";
  execFileSync("npx", ["esbuild", "lib/cv-generator/html-guardado.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const { htmlDelCV } = await import(`../${salida}`);
  try { unlinkSync(salida); } catch {}
  const html = htmlDelCV({ nombre: "Ana", experiencia: [{ puesto: "Camarera", fechas: "2024" }] });
  return /const html = htmlDelCV\(cvData\)/.test(post) && !/cvText \|\| ""/.test(post) &&
    /htmlDelCV\(formData\)/.test(guardar) &&
    /cv-page/.test(html) && html.includes("Ana") && !html.trim().startsWith("{") &&
    htmlDelCV(null) === "";
});

test("normalizar ordena, quita filas vacias y no se inventa idiomas", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-normalizar.cjs";
  execFileSync("npx", ["esbuild", "lib/cv-generator/normalizar.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const { normalizar } = await import(`../${salida}`);
  try { unlinkSync(salida); } catch {}
  const salida2 = "scripts/.tmp-plantillas.cjs";
  execFileSync("npx", ["esbuild", "lib/cv-generator/plantillas.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida2}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const cv = normalizar({
    nombre: "Ana", idiomas: "",
    experiencia: [
      { fechas: "2015 - 2018", puesto: "Dependienta", empresa: "A", descripcion: "" },
      { fechas: "", puesto: "", empresa: "", descripcion: "" },              // la fila en blanco del formulario
      { fechas: "2021 - 2024", puesto: "Camarera", empresa: "B", descripcion: "servir\n- cobrar" },
    ],
  });
  // Auditoria del 2 oct 2026: el trabajo actual salia debajo de uno mas viejo,
  // una experiencia sin puesto desaparecia sin avisar y "B2" era un 70 % cualquiera.
  const cv2 = normalizar({
    nombre: "Ana", idiomas: "Inglés:B2, Francés:C1",
    experiencia: [
      { fechas: "2019 - 2024", puesto: "Ayudante de cocina", empresa: "A" },
      { fechas: "2023 - Actualidad", puesto: "Jefa de partida", empresa: "B" },
      { fechas: "2017 - 2018", puesto: "", empresa: "Pulpería Ezequiel", descripcion: "cocer pulpo" },
    ],
    formacion: [{ titulo: "", centro: "Escuela de Hostelería" }],
  });
  const { generarCV } = await import(`../${salida2}`);
  const html = generarCV({ nombre: "Ana", perfilProfesional: "Primera línea\nSegunda línea", templateId: "clasica" });
  try { unlinkSync(salida2); } catch {}
  return cv.experiencia.length === 2 &&
    cv.experiencia[0].puesto === "Camarera" &&                              // la mas reciente primero
    JSON.stringify(cv.experiencia[0].descripcion) === JSON.stringify(["servir", "cobrar"]) &&
    cv.idiomas.length === 0 &&                                              // nada de "Espanol 100 %"
    cv2.experiencia[0].puesto === "Jefa de partida" &&                      // "Actualidad" va la primera
    cv2.experiencia.some((e) => e.puesto === "Pulpería Ezequiel") &&       // sin puesto no se pierde
    cv2.formacion.length === 1 &&
    cv2.idiomas[0].nivel === 70 && cv2.idiomas[1].nivel === 85 &&          // B2 y C1
    /Primera línea<br>Segunda línea/.test(html);                            // los saltos del perfil salen
});

test("Guzzi manda al editor de CV en vez de hablar de carretilleros", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-editarcv.cjs";
  execFileSync("npx", ["esbuild", "lib/guzzi/intents.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const { detectIntent } = await import(`../${salida}`);
  try { unlinkSync(salida); } catch {}
  const casos = [
    ["cambiar mi experiencia de carretillero", "editar_cv"],   // antes: buscar_cursos
    ["quiero cambiar el puesto de mi cv", "editar_cv"],        // antes: buscar
    ["quita el trabajo de carretillero del cv", "editar_cv"],
    ["¿puedo editar mi curriculum?", "editar_cv"],
    // Y lo que NO debe cambiar:
    ["quiero un curso de carretillero en Pamplona", "buscar_cursos"],
    ["busco trabajo de carretillero en Tudela", "buscar"],
    ["quiero cambiar de trabajo", "buscar"],
    ["mejorar mi cv", "cv_mejorado"],
  ];
  let bien = true;
  for (const [frase, esperado] of casos) {
    const r = detectIntent(frase);
    if (r !== esperado) { console.log(`      "${frase}" -> ${r} (se esperaba ${esperado})`); bien = false; }
  }
  // Y la respuesta no promete lo que no puede hacer.
  const chat = leerFuente("app/api/gusi/chat/route.ts");
  const bloque = chat.slice(chat.indexOf('preIntent === "editar_cv"'), chat.indexOf('preIntent === "editar_cv"') + 2600);
  return bien && bloque.includes("/app/curriculum") && /Yo no puedo escribir dentro de tu CV/.test(bloque) &&
    // y no suelta el mismo parrafo cada vez que se lo piden
    /yaLeDijimosDondeEs/.test(bloque);
});

test("mejorar el CV con IA escribe en el formulario y se puede deshacer", () => {
  const c = leerFuente("app/app/curriculum/Content.tsx");
  const fn = c.slice(c.indexOf("async function generarYMejorar"), c.indexOf("function deshacerMejora"));
  return /setFormAntesDeMejorar\(antes\)/.test(fn) && /setForm\(nuevo\)/.test(fn) &&
    // y si la IA falla, se dice; antes se tragaba el error y parecia que no hacia nada
    /setError\(/.test(fn) && !/catch \{ \/\* usa el perfil original/.test(fn) &&
    /if \(formAntesDeMejorar\) setForm\(formAntesDeMejorar\)/.test(c);
});

// ── EL CENTINELA RECORRE LA APP COMO UN USUARIO CADA MAÑANA ────────────────
//
// Los fallos de la semana (Mejorar que no cambiaba nada, el PDF del movil,
// Guzzi hablando de cursos, la bienvenida en 401) respondian 200 por separado:
// solo se veian haciendo el camino entero. El recorrido lo hace cada dia.
test("el centinela hace el recorrido de usuario cada dia", () => {
  const c = leerFuente("app/api/admin/centinela/route.ts");
  const rec = leerFuente("lib/centinela/recorrido.ts");
  const comprobaciones = (rec.match(/anota\("/g) || []).length;
  return /await recorridoDeUsuario\(anota\)/.test(c) &&
    // los seis caminos, cada uno con el fallo del que nace
    ["/api/cv/mejorar", "/api/cv/ats-score", "/api/gusi/chat", "/api/cv/pdf-template"].every((r) => rec.includes(r)) &&
    /LIKE '\{%'/.test(rec) && /bienvenida_en/.test(rec) && comprobaciones >= 6 &&
    // la cuenta de comprobacion no es de las que borra el kit de auditoria
    /delivered\+recorrido@resend\.dev/.test(rec);
});

// ── ELIMINAR LA CUENTA LO BORRA TODO (RGPD) ────────────────────────────────
//
// Borraba once tablas y dejaba las conversaciones con Guzzi, entrevistas,
// cursos, au pair, contactos... y las fotos, que estan en "avatars/<id>" y
// "au-pair/<id>/" (se borraba "<id>/avatar", que no existe) y son publicas.
test("eliminar la cuenta borra todas las tablas y las fotos de verdad", () => {
  const ruta = leerFuente("app/api/user/delete-account/route.ts");
  const lib = leerFuente("lib/cuenta/borrar-datos.ts");
  const rec = leerFuente("lib/centinela/recorrido.ts");
  const necesarias = ["gusi_conversations", "entrevistas", "usage_tracking", "curso_progreso", "au_pair_profiles",
    "user_contacts", "cv_cartas", "notificaciones", "user_cvs", "push_subscriptions"];
  return /await borrarDatosDeUsuario\(/.test(ruta) && !/pool\.query\("DELETE FROM/.test(ruta) &&
    necesarias.every((t) => lib.includes(`${t}:`)) &&
    /"avatars"/.test(lib) && /`au-pair\/\$\{userId\}`/.test(lib) &&
    // si algo falla no se borra la cuenta a medias
    /if \(fallos\.length\)/.test(ruta) &&
    // y el centinela avisa si aparece una tabla nueva sin borrar
    /borrar la cuenta conoce todas las tablas/.test(rec);
});

// ── NINGUNA OFERTA ENTRA INVISIBLE ─────────────────────────────────────────
//
// El 30 sep 2026 habia 290.707 ofertas con isActive vacio: el buscador solo
// ensena isActive = true, asi que nadie veia 70.732 de Suecia y 9.972 de
// Polonia. Venian de european-apis.ts, que insertaba sin isActive.
test("los insertores europeos guardan las ofertas activas y con pais", () => {
  const e = leerFuente("lib/job-search/european-apis.ts");
  const inserts = e.match(/INSERT INTO "JobListing" \([^)]*\)/g) || [];
  const mig = leerFuente("db/migrations/008_ofertas_visibles_por_defecto.sql");
  return inserts.length === 3 &&
    inserts.every((i) => i.includes('"isActive"') && i.includes('"scrapedAt"') && i.includes('"country"')) &&
    !/ON CONFLICT \("id"\) DO NOTHING/.test(e) &&
    /ALTER COLUMN "isActive" SET DEFAULT true/.test(mig);
});

// ── LAS OFERTAS NO ENSEÑAN "&euro;" ────────────────────────────────────────
//
// Careerjet manda el texto con entidades HTML y se guardaba tal cual: 68.425
// sueldos con "&euro;" y 30.499 con "&pound;" en ofertas vivas (30 sep 2026),
// y la pagina de /trabajar-en/es/camarero ensenaba "&euro;1450 - 1500 per month".
test("las ofertas se guardan sin entidades HTML y sin cambiar de id", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-entidades.cjs";
  execFileSync("npx", ["esbuild", "lib/job-search/entidades.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const { sinEntidades } = await import(`../${salida}`);
  try { unlinkSync(salida); } catch {}
  const bien =
    sinEntidades("&euro;1450 - 1500 per month") === "€1450 - 1500 per month" &&
    sinEntidades("Johnson &amp; Johnson") === "Johnson & Johnson" &&
    sinEntidades("Cocinero/a &#8211; Tudela") === "Cocinero/a – Tudela" &&
    sinEntidades("&pound;25,000 a year") === "£25,000 a year" &&
    sinEntidades("R&D &raro;") === "R&D &raro;";           // lo desconocido se deja
  const w = leerFuente("lib/job-search/sync-worker.ts");
  return bien &&
    /const id = makeId\(j\.title, j\.company, j\.city, j\.source\)/.test(w) &&  // id con el texto original
    /sinEntidades\(j\.title\), sinEntidades\(j\.company\)/.test(w) &&
    /sinEntidades\(j\.salary\)/.test(w);
});

// ── LOS SUELDOS SE LEEN BIEN Y NO LOS MUEVE LA BASURA ──────────────────────
//
// El 30 sep 2026 "camarero" en Espana daba minimo 144 € y maximo 95 €: la
// expresion SQL del maximo solo dejaba las dos ultimas cifras. Y la media la
// subian a 30.481 € anuncios de "camarero de barra" a 72.000-90.000 €, cuando
// la mediana real era 20.500 €. "Negociar salario" daba ademas error 500 por
// buscar en la descripcion de 2,4 millones de ofertas.
test("los sueldos se interpretan bien y el resumen usa la mediana", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-salarios.cjs";
  execFileSync("npx", ["esbuild", "lib/salarios/anual.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const { salarioAnualEuros, resumirSalarios } = await import(`../${salida}`);
  try { unlinkSync(salida); } catch {}
  const r = (t) => JSON.stringify(salarioAnualEuros(t));
  const bien =
    r("18.000 - 22.095 €") === JSON.stringify({ min: 18000, max: 22095 }) &&
    r("&euro;24000 per year") === JSON.stringify({ min: 24000, max: 24000 }) &&
    r("24,000 - 28,000") === JSON.stringify({ min: 24000, max: 28000 }) &&
    r("&euro;1802 per month") === "null" &&        // mensual: 12 o 14 pagas, no se adivina
    r("&euro;11.85 per hour") === "null" &&
    r("$45,000 per year") === "null";
  // Diez sueldos normales y tres absurdos: la mediana no se mueve.
  const textos = ["18000", "19000", "19500", "20000", "20500", "21000", "21500", "22000", "23000", "24000",
    "72000 - 90000", "72000 - 90000", "72000 - 90000"];
  const res = resumirSalarios(textos);
  const negociar = leerFuente("app/api/salarios/negociar/route.ts");
  const api = leerFuente("app/api/salarios/route.ts");
  return bien && res.tipico === 21500 && res.conSalario === 13 &&
    !/description ILIKE/.test(negociar) &&
    !api.includes("substring(salary from '.*(") &&
    // La lista de arriba: oficios comunes, no titulos exactos de una agencia.
    api.includes("OCUPACIONES_COMUNES.map") && !/GROUP BY ocupacion/.test(api);
});

// ── AVISAR ANTES DE MANDAR UN CV A UNA DIRECCION DEDUCIDA ──────────────────
//
// 1.050.269 ofertas tienen un correo deducido ("probable") y 25.956 uno
// verificado (30 sep 2026); 9 de 25 envios de septiembre rebotaron. Michel
// decidio que se avise antes de enviar. Cada pantalla que envia y puede usar
// una direccion deducida tiene que pasar por confirmarEnvioADireccion.
test("todas las pantallas que envian CV avisan si la direccion es deducida", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-confirmar.cjs";
  execFileSync("npx", ["esbuild", "lib/confirmar-direccion.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const { esDireccionDeducida } = await import(`../${salida}`);
  try { unlinkSync(salida); } catch {}
  const reglas = esDireccionDeducida("media") && esDireccionDeducida("baja") &&
    esDireccionDeducida(undefined, true) && !esDireccionDeducida("alta") && !esDireccionDeducida(undefined);
  // AutoSendSetup queda fuera: ahi el correo lo escribe la persona.
  const sitios = ["components/JobCard.tsx", "app/app/ofertas/[id]/OfertaDetalleClient.tsx",
    "app/app/notificaciones/page.tsx", "components/ChatSendPanel.tsx", "app/app/empresas/page.tsx",
    "components/AuPairOfertasRecientes.tsx"];
  const sinAviso = sitios.filter((f) => !leerFuente(f).includes("confirmarEnvioADireccion({"));
  if (sinAviso.length) console.log("      sin aviso: " + sinAviso.join(", "));
  const guzzi = (leerFuente("components/GusiChat.tsx").match(/confirmarEnvioADireccion\(\{/g) || []).length;
  return reglas && sinAviso.length === 0 && guzzi >= 2;
});

// ── LAS ALERTAS SE QUITAN CON UN CLIC ──────────────────────────────────────
//
// Mandan un correo al dia, se crean solas al registrarse con ciudad y no habia
// forma de quitarlas: ni pantalla ni enlace (30 sep 2026).
test("las alertas llevan un enlace de baja firmado que funciona", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-baja.cjs";
  execFileSync("npx", ["esbuild", "lib/alertas/baja.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  process.env.ALERTS_SECRET = "secreto-de-prueba";
  const { firmaBaja, firmaBajaValida, enlaceBaja } = await import(`../${salida}`);
  try { unlinkSync(salida); } catch {}
  const f = firmaBaja("usuario-1");
  const firma = f && firmaBajaValida("usuario-1", f) && !firmaBajaValida("usuario-2", f) &&
    !firmaBajaValida("usuario-1", "inventada") && /\/api\/alertas\/baja\?u=usuario-1&t=/.test(enlaceBaja("usuario-1"));
  delete process.env.ALERTS_SECRET;
  const envio = leerFuente("app/api/push/send-alerts/route.ts");
  const correo = leerFuente("lib/email/smtp-sender.ts");
  const ruta = leerFuente("app/api/alertas/baja/route.ts");
  return firma && envio.includes("bajaUrl: enlaceBaja(alerta.user_id)") &&
    correo.includes("Dejar de recibir estas alertas") && correo.includes('"List-Unsubscribe-Post": "List-Unsubscribe=One-Click"') &&
    /UPDATE job_alerts SET active = false WHERE user_id = \$1/.test(ruta) && ruta.includes("export async function POST");
});

// El recordatorio del primer dia: 78 avisados, 0 primeros CV (23-29 sep 2026).
// Ahora lleva ofertas reales de su ciudad y el asunto con la cifra.
test("el recordatorio del primer dia lleva ofertas reales de su ciudad", () => {
  const ruta = leerFuente("app/api/onboarding/recordatorios/route.ts");
  const correo = leerFuente("lib/email/smtp-sender.ts");
  const primerDia = correo.slice(correo.indexOf("export async function sendPrimerDiaEmail"), correo.indexOf("export async function sendBienvenidaAtrasadaEmail"));
  return /ofertas: await ofertasRecientesEn\(ciudad\)/.test(ruta) &&
    primerDia.includes("plantillaSencilla(") && primerDia.includes("listaOfertas(") &&
    !primerDia.includes("headerGradient(");
});

// La gente escribe la ciudad como quiere: "Tudela navarra" no encontraba nada,
// "Portugal" encontraba Portugalete y "Santo domingo, republica dominicana"
// sin la coma encontraba Santo Domingo de la Calzada (30 sep 2026).
test("las ofertas del correo entienden como escribe la gente su ciudad", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-lugar.cjs";
  execFileSync("npx", ["esbuild", "lib/email/ofertas-para-correo.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const { candidatos } = await import(`../${salida}`);
  try { unlinkSync(salida); } catch {}
  const src = leerFuente("lib/email/ofertas-para-correo.ts");
  const igual = (a, b) => JSON.stringify(a) === JSON.stringify(b);
  return igual(candidatos("Tudela navarra"), ["Tudela navarra", "Tudela"]) &&
    igual(candidatos("Logroño, La Rioja"), ["Logroño, La Rioja", "Logroño"]) &&
    igual(candidatos("Santo domingo, república dominicana"), ["Santo domingo, república dominicana"]) &&
    /LISTA_PAISES\.find/.test(src) && /LOWER\(country\) = \$1/.test(src);
});

// ── NUESTROS CORREOS NO INSISTEN EN DIRECCIONES QUE REBOTAN ────────────────
//
// Del 1 al 29 sep 2026 rebotaron 392 alertas (mas que las 218 que llegaron),
// todas a dos cuentas de prueba sin buzon. Eso hunde la entrega de todo lo que
// sale de noreply@, recordatorios y bienvenidas incluidos.
test("los correos propios no se mandan a direcciones que rebotan", () => {
  const s = leerFuente("lib/email/smtp-sender.ts");
  const w = leerFuente("app/api/cv-sender/entrega/route.ts");
  const cuerpo = (nombre) => s.slice(s.indexOf(`async function ${nombre}(`), s.indexOf(`async function ${nombre}(`) + 1000);
  return /if \(await direccionQueRebota\(to\)\) return;/.test(cuerpo("sendEmail")) &&
    /if \(await direccionQueRebota\(to\)\) return false;/.test(cuerpo("enviarCorreo")) &&
    /WHERE email = \$1 AND \(permanente OR veces >= 2\)/.test(s) &&
    /if \(rebote && destinatario\)[\s\S]{0,600}INSERT INTO correos_rebotados/.test(w);
});

// ── NO MANDAR CVs A DIRECCIONES QUE SE SABE QUE NO LLEGAN ──────────────────
//
// Del 1 al 29 sep 2026 rebotaron 9 de 25 envios (36 %): direcciones deducidas
// que no existian y una "ejemplo@domain.com" sacada de una plantilla. Todos
// nuestros correos salen por la misma cuenta de Resend, asi que cada rebote
// resta entrega a las bienvenidas y a las alertas.
test("los envios de CV se paran en direcciones de relleno o que ya rebotaron", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-direccion.cjs";
  execFileSync("npx", ["esbuild", "lib/cv-sender/direccion-segura.ts", "--bundle",
    "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
    { stdio: "pipe", shell: true });
  const { esDireccionDeRelleno } = await import(`../${salida}`);
  const casos = [
    ["ejemplo@domain.com", true], ["rrhh@domain.com", true], ["tu@example.com", true], ["tuemail@gmail.com", true],
    ["rrhh@mercadona.es", false], ["info@grupo-jorge.com", false], ["seleccion@user.es", false],
  ];
  let bien = true;
  for (const [email, esperado] of casos) {
    if (esDireccionDeRelleno(email) !== esperado) { console.log(`      ${email} -> ${!esperado}`); bien = false; }
  }
  try { unlinkSync(salida); } catch {}
  // Y las dos puertas por las que entra un envio lo comprueban.
  const send = leerFuente("app/api/cv-sender/send/route.ts");
  const ds = leerFuente("lib/cv-sender/direccion-segura.ts");
  return bien &&
    /const motivoNoEnviar = await motivoParaNoEnviar\(companyEmail\);\s*if \(motivoNoEnviar\)/.test(send) &&
    send.includes("if (await motivoParaNoEnviar(oferta.emailEmpresa)) continue;") &&
    /\.eq\("status", "rebotado"\)/.test(ds) && /hard bounce\|spam/.test(ds);
});

// Auditoria del 3 oct 2026: el correo que recibe la empresa sale de
// noreply@buscaycurra.es y pintaba como HTML el nombre de la empresa, el
// puesto, el nombre de la persona y la carta. Con una cuenta gratis se podian
// meter enlaces o imagenes propios desde la direccion oficial.
test("los correos de envio de CV escapan todo lo que escribe la persona", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-email-sender.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/cv-sender/email-sender.ts", "--bundle",
      "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
      { stdio: "pipe", shell: true });
    const { buildCVEmailHTML, buildConfirmationEmailHTML } = await import(`../${salida}`);
    const malo = (campo) => `${campo}<script>x()</script><a href="https://malo.example">pulsa</a><img src=x>`;
    const html = buildCVEmailHTML(
      { userName: malo("Ana"), userEmail: "ana@correo.es", userPhone: malo("600"), cvPdfBuffer: Buffer.from("") },
      `Hola\n${malo("linea")}`, malo("Empresa"), { sendId: "s1", userId: "u1" })
      + buildConfirmationEmailHTML(malo("Ana"), malo("Empresa"), malo("Chef"));
    const colados = html.match(/<script|<a href="https:\/\/malo|<img src=x/g) || [];
    if (colados.length) console.log(`     ↳ ${colados.length} etiqueta(s) sin escapar`);
    return colados.length === 0 && html.includes("&lt;script&gt;");
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    try { unlinkSync(salida); } catch {}
  }
});

// Auditoria del 3 oct 2026: se podia mandar el mismo CV a la misma empresa al
// minuto, porque la espera de 15 dias no contaba "entregado" (el estado en que
// acaba casi todo envio). Ahora usa la misma lista que la cuota del plan. Y el
// envio desde Guzzi a un negocio se la saltaba entera.
test("la espera de 15 dias por empresa cuenta los mismos estados que la cuota", () => {
  const f = trackerSrc.match(/export async function canSendToCompany[\s\S]*?\r?\n}\r?\n/)?.[0] || "";
  const local = leerFuente("app/api/gusi/send-cv-local/route.ts");
  return f.includes('.in("status", ESTADOS_QUE_GASTAN_CUOTA)') && !/\.in\(\s*"status"\s*,\s*\[/.test(f)
    && local.includes("canSendToCompany(userId, companyEmail)") && local.includes("motivoParaNoEnviar(companyEmail)");
});

// Auditoria del 3 oct 2026: "He olvidado mi contraseña" lo mandaba Supabase en
// ingles ("Reset Your Password") y su enlace solo valia en el navegador donde se
// pidio: abierto desde Gmail en el movil decia "no es valido". De once personas
// que lo pidieron, cuatro no han entrado nunca. Ahora el correo es nuestro y el
// enlace lleva token_hash, que se verifica en cualquier navegador.
test("recuperar la contraseña: correo propio y enlace que vale en cualquier navegador", () => {
  const pagina = leerFuente("app/auth/recuperar/page.tsx");
  const api = leerFuente("app/api/auth/recuperar/route.ts");
  const nueva = leerFuente("app/auth/nueva-contrasena/page.tsx");
  const mw = leerFuente("middleware.ts");
  const correo = leerFuente("lib/email/smtp-sender.ts");
  const fallos = [];
  if (pagina.includes("resetPasswordForEmail") || !pagina.includes('"/api/auth/recuperar"')) fallos.push("la pagina no usa /api/auth/recuperar");
  if (!/generateLink\(\{ type: "recovery"/.test(api) || !api.includes("token_hash=")) fallos.push("el endpoint no genera el enlace con token_hash");
  // Haya cuenta o no, la misma respuesta: si no, sirve para saber quien esta registrado.
  if (!/if \(error \|\| !tokenHash\) \{[\s\S]{0,400}return NextResponse\.json\(\{ ok: true \}\);/.test(api)) fallos.push("sin cuenta no contesta igual que con cuenta");
  if (!api.includes('checkUserRateLimit("recuperar-1min"') || !api.includes('checkUserRateLimit("recuperar-ip"')) fallos.push("sin topes contra el abuso");
  if (!/verifyOtp\(\{ token_hash: tokenHash, type: "recovery" \}\)/.test(nueva)) fallos.push("nueva-contrasena no verifica el token_hash");
  if (!mw.includes('pathname !== "/auth/nueva-contrasena"')) fallos.push("con sesion abierta, el middleware saca de nueva-contrasena");
  if (!correo.includes('"Cambia tu contraseña de BuscayCurra"')) fallos.push("el correo no esta en español");
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});

// Auditoria del 3 oct 2026, ofertas guardadas: la ficha decia "Guardada" tres
// segundos y volvia a "Guardar", no habia forma de quitar una (y el aviso del
// tope del plan decia "borra alguna"), y las guardadas que ya no existen
// contaban para el tope sin verse.
test("las ofertas guardadas se pueden quitar y la ficha recuerda si lo estan", () => {
  const ficha = leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx");
  const lista = leerFuente("app/app/guardados/Content.tsx");
  const fallos = [];
  if (/setTimeout\(\(\) => setGuardado\(false\)/.test(ficha)) fallos.push("la ficha vuelve sola a 'Guardar'");
  if (!ficha.includes('action: quitar ? "unsave" : "save"')) fallos.push("el boton de la ficha no quita");
  if (!/setGuardado\(!!data\.guardados\?\.some/.test(ficha)) fallos.push("la ficha no mira si ya esta guardada");
  if (!lista.includes('action: "unsave"') || !lista.includes("Quitar de guardadas")) fallos.push("guardados no tiene boton de quitar");
  if (!lista.includes("jobData.notFound")) fallos.push("las guardadas que ya no existen no se avisan");
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});

// Auditoria del 3 oct 2026, buscador: empresa y descripcion en minusculas en
// todas las tarjetas; sin resultados devolvia 50 ofertas de cualquier cosa de
// las APIs externas (y tardaba hasta 25 s); y "jornada parcial" o "remoto"
// devolvian lo mismo que sin filtro porque el respaldo por ciudad lo ignoraba.
test("el buscador no inventa resultados ni se salta los filtros", () => {
  const s = leerFuente("app/api/jobs/search/route.ts");
  const fallos = [];
  if (/const company = \([^;]*\)\.toLowerCase\(\)/.test(s) || !s.includes("empresa: empresaVisible(empresaOriginal)")) fallos.push("la empresa sale en minusculas");
  if (/descripcion: description\.slice/.test(s)) fallos.push("la descripcion sale en minusculas");
  if (/await buscarOfertasReales\(keyword, location, 50\);\s*return NextResponse/.test(s)) fallos.push("las ofertas externas no se filtran por puesto");
  if (!/tituloCoincide\(o\.titulo/.test(s) || !/setTimeout\(\(\) => ok\(\[\]\), 8000\)/.test(s)) fallos.push("sin filtro por titulo o sin tope de tiempo");
  // Desde el 5 nov 2026 también respeta el filtro de discapacidad (&& !inclusiva).
  if (!/!categoria && !jornada && !experiencia( && !inclusiva)?\)/.test(s)) fallos.push("el respaldo por ciudad se salta la jornada");
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});

// Auditoria del 3 oct 2026: casi todas las ofertas de Adzuna con mas de una
// semana ya no existian en origen (404/410) y seguian activas: se podia gastar
// un envio en un puesto cerrado. La ficha lo comprueba al abrirse y el buscador
// en segundo plano; solo un 404/410 claro retira una oferta.
test("las ofertas retiradas en origen se avisan y no gastan envios", () => {
  const viva = leerFuente("lib/job-search/oferta-viva.ts");
  const ficha = leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx");
  const busca = leerFuente("app/api/jobs/search/route.ts");
  const fallos = [];
  if (!/res\.status === 404 \|\| res\.status === 410 \? false/.test(viva)) fallos.push("no distingue 404/410");
  if (!viva.includes(`UPDATE "JobListing" SET "isActive" = false`)) fallos.push("no retira la oferta");
  if (!ficha.includes("/api/jobs/comprobar?id=") || !ficha.includes("disabled={enviando || !cvListo || retirada}")) fallos.push("la ficha no avisa o deja enviar");
  if ((busca.match(/comprobarEnSegundoPlano\(/g) || []).length < 2) fallos.push("el buscador no comprueba lo que enseña");
  fallos.forEach((f) => console.log(`     ↳ ${f}`));
  return fallos.length === 0;
});

// Auditoria del 3 oct 2026: EURES guardaba el codigo del pais como ciudad y las
// tarjetas decian "FR" o "NO" (371.622 ofertas).
test("las ofertas de EURES guardan el nombre del pais, no el codigo", () => {
  const s = leerFuente("app/api/jobs/sync-eures/route.ts");
  return !/city: paisDe\(jv\)\.toUpperCase\(\)/.test(s) && s.includes('new Intl.DisplayNames(["es"], { type: "region" })')
    && s.includes("city: ciudadDe(jv)");
});

// La UE llama "EL" a Grecia y la aplicacion "GR": el 6 nov 2026 habia 25
// ofertas griegas de EURES con pais "el" que no salian al buscar en Grecia.
test("las ofertas griegas de EURES se guardan en Grecia (GR), no en 'EL'", () => {
  const s = leerFuente("app/api/jobs/sync-eures/route.ts");
  const funcion = s.slice(s.indexOf("function paisDe("), s.indexOf("async function buscarEures"));
  return funcion.includes('return pais === "el" ? "gr" : pais;') && s.includes("const pais = paisDe(jv);");
});

// Auditoria del 3 oct 2026: a una camarera que pedia un puesto de mecanico la
// carta le inventaba "cambios de aceite al coche familiar". Probado contra la
// IA: con la regla, 0 de 3 cartas inventan; sin ella, 3 de 3. La carta sale a
// nombre de la persona y le pueden preguntar por ello en la entrevista.
test("la carta de los envios prohibe inventar experiencia y datos de contacto", () => {
  const p = leerFuente("lib/cv-sender/cv-personalizer.ts");
  return p.includes("NO INVENTES NADA") && p.includes("NO le inventes relación con el oficio")
    && p.includes("Firma SOLO con el nombre");
});

// ── LA WEB PUBLICA NO PUEDE MENTIR ─────────────────────────────────────────
//
// El 22 sep 2026 el centro de ayuda decia "2 envios de CV al dia" en el plan
// gratuito y "5" en Esencial, cuando de verdad eran 3 y 15, y hablaba de un plan
// Basico que ya no se vende; tambien decia 90 dias para repetir empresa cuando el
// codigo usa 15. Las cifras se sacan de lib/plan-limits.ts, no se escriben a mano.
for (const fichero of ["lib/guias/contenido.ts", "components/CentroAyuda.tsx"]) {
  test(`las cifras de ${fichero.split("/").pop()} salen del codigo, no a mano`, () => {
    const src = leerFuente(fichero);
    if (!src.includes('from "@/lib/plan-limits"')) return false;
    // Solo el codigo: los comentarios que cuentan este fallo citan las cifras malas.
    const codigo = src.split("\n").filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join("\n");
    // Un numero pegado a "envios ... dia" es una cifra escrita a mano.
    const aMano = /\b\d+\s*(envios|env[ií]os)\s*(de CV\s*)?(al|por)\s*d[ií]a/i.test(codigo);
    if (aMano) console.log("      hay un limite escrito a mano en " + fichero);
    return !aMano;
  });
}

// Si se incrusta un video y la politica de seguridad no lo permite, el navegador
// no enseña ningun error: sale un hueco en blanco. Por eso se comprueba que lo
// que se incrusta (youtube-nocookie) es exactamente lo que la cabecera permite.
test("los videos de las campañas se pueden ver de verdad", () => {
  const csp = leerFuente("next.config.ts");
  const video = leerFuente("components/novedades/VideoNovedad.tsx");
  const permitido = /frame-src[^;]*https:\/\/www\.youtube-nocookie\.com/.test(csp);
  const usado = video.includes("https://www.youtube-nocookie.com/embed/");
  return permitido && usado;
});

test("las novedades estan en el mapa del sitio y tienen su RSS", () => {
  const s = leerFuente("app/sitemap.ts");
  const rss = leerFuente("app/novedades/rss.xml/route.ts");
  return s.includes('from "@/lib/novedades/contenido"') &&
    s.includes("/novedades/${n.slug}") &&
    rss.includes("application/rss+xml") &&
    rss.includes("novedadesOrdenadas");
});

test("la web publica enlaza las funciones y las novedades", () => {
  const pie = leerFuente("components/PublicFooter.tsx");
  const cabecera = leerFuente("components/PublicHeader.tsx");
  return pie.includes('href: "/novedades"') && pie.includes('href: "/funciones"') &&
    cabecera.includes('href="/funciones"') && cabecera.includes('href="/guias"');
});

test("las guias de uso estan en el mapa del sitio", () => {
  const s = leerFuente("app/sitemap.ts");
  return s.includes('from "@/lib/guias/contenido"') && s.includes("/guias/${g.slug}");
});

// Una pagina publica sin enlaces internos no la encuentra nadie: /descargar y
// /precios ya estuvieron meses sin que las enlazara ninguna navegacion.
test("las paginas publicas enlazan con el resto de la web", () => {
  const sinPie = ["app/guias/page.tsx", "app/precios/page.tsx", "app/soporte/page.tsx",
    "app/cursos/page.tsx", "app/trabajar-en/page.tsx", "app/cv-por-pais/page.tsx",
    "app/llevarte-el-paro/page.tsx", "app/derechos-au-pair/page.tsx"]
    .filter((f) => !leerFuente(f).includes("<PublicFooter />"));
  if (sinPie.length) console.log("      sin pie de pagina: " + sinPie.join(", "));
  return sinPie.length === 0;
});

// El repositorio es publico. Seis scripts del crontab llevaban la clave de
// administracion escrita dentro; ahora la leen de .env.local en el servidor.
test("los scripts del VPS no llevan claves escritas", () => {
  const nombres = readdirSync("scripts/vps");
  const malos = nombres.filter(n => {
    const s = leerFuente("scripts/vps/" + n);
    return /^[A-Z_]*(SECRET|TOKEN|PASSWORD|API_KEY)=["']?[A-Za-z0-9_./+=-]{12,}/m.test(s)
        || /"(password|pass|secret|token)"\s*:\s*"[^"]+/i.test(s)
        || /x-(sync|admin)-secret:\s*[A-Za-z0-9_-]{12,}/i.test(s);
  });
  if (malos.length) console.log("      con clave escrita: " + malos.join(", "));
  return nombres.length > 0 && malos.length === 0;
});

// Sin agrupar, el centinela gritaba cada dia por nombres de fuente retirados
// (careerjet_US...) y por ciudades de Careerjet que esperan turno (EURES_SEA...).
// Una alarma que siempre suena se ignora, y entonces tampoco se ve la de verdad.
test("el centinela agrupa Careerjet y descarta nombres de fuente retirados", () => {
  const c = leerFuente("app/api/admin/centinela/route.ts");
  return c.includes("Careerjet (EURES_ciudad)") && c.includes("NOT LIKE 'careerjet!_%'");
});
// 4 nov 2026: con JobListing por encima de 4,5 millones de filas, recorrerla
// tardaba de 20 s a más de 2 minutos y el pool corta a los 15: cuatro controles
// decian «no se pudo comprobar» cada mañana. Ahora los paises van por indice
// (paran en 500), bandera y caducidad por muestra, y solo las fuentes recorren
// la tabla, lanzadas al empezar. El cron espera hasta 10 minutos. Y el de la
// bandera no podia fallar desde septiembre: LIKE 'ADZUNA[_]%' es de SQL Server
// y en Postgres no casa con nada.
test("el centinela mira las ofertas sin cortarse y el control de la bandera puede fallar", () => {
  const c = leerFuente("app/api/admin/centinela/route.ts");
  const sh = leerFuente("scripts/vps/centinela.sh");
  const fuentesAlEmpezar = c.indexOf("const fuentesGrandes = consultaLarga(") > 0
    && c.indexOf("const fuentesGrandes = consultaLarga(") < c.indexOf("// ── 1. Ningún país")
    && c.includes("await fuentesGrandes");
  return fuentesAlEmpezar
    && c.includes("SET LOCAL statement_timeout = ${ms}")
    && c.includes(`"isActive" = true AND lower(country) = c LIMIT \${UMBRAL}`)
    && (c.match(/TABLESAMPLE SYSTEM/g) || []).length >= 3
    && !c.includes(`"sourceName" LIKE 'ADZUNA[_]%'`)
    && c.includes(`"isActive" AND "sourceName" LIKE 'ADZUNA!_%' ESCAPE '!'`)
    && sh.includes("--max-time 600");
});

// ── TOCAR UNA NOTIFICACION HACE ALGO AL MOMENTO ───────────────────────
//
// La pagina de notificaciones esperaba a marcar la notificacion como leida
// ANTES de desplegarla o de navegar:
//
//     if (!n.leida) await marcarLeida(n.id);
//     router.push(...)
//
// Asi que al tocar una notificacion no pasaba nada hasta que volvia la
// peticion. En el movil eso es tocar y que la aplicacion parezca rota: tocas
// otra vez, y otra. La campana no lo esperaba; las dos pantallas hacian lo
// mismo de forma distinta.
//
// Marcar como leida es un efecto secundario y no tiene que bloquear nada.
const notifPagSrc = leerFuente("app/app/notificaciones/page.tsx");

test("tocar una notificacion no espera a la red para abrirse", () =>
  !notifPagSrc.includes("await marcarLeida"));

test("marcar todas no va de una en una esperando cada respuesta", () =>
  notifPagSrc.includes("Promise.allSettled"));

// El boton de la campana solo tenia title, que en el movil no vale como nombre
// accesible: el lector de pantalla no lo anuncia.
test("el boton de la campana tiene nombre accesible", () =>
  leerFuente("components/NotificationBell.tsx").includes("aria-label="));

// ── PLAZAS REALES DE CURSOS (8 oct 2026) ──────────────────────────────
//
// Cinco fuentes de datos abiertos, cada una con sus manías, y las cinco se
// rompieron de alguna forma al probarlas con los datos de verdad:
//   · Lanbide y el SOC van en Windows-1252: leídos como UTF-8, "Formación"
//     sale "Formaci�n" y "ESTÈTIQUES" sale "EST�TIQUES".
//   · El SOC da las fechas mes/día/año ("06/29/2026").
//   · El SOC repite cursos y el Consorci repite grupos con otra fecha: sin
//     quitar repetidos, el upsert falla por meter el mismo id dos veces.
//   · Navarra marca "para desempleados" con 1/0, no con Sí/No.
// Y lo que se enseña tiene que ser verdad: "competencias digitales DOCENTES"
// no es una plaza para quien busca su primer trabajo de oficina, y la salida
// hacia los cursos de pago no puede ser una redirección abierta.
// Se compila el código de verdad y se le pasan datos como los reales.
test("las plazas de cursos se leen bien de las seis fuentes", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-plazas-entrada.ts";
  const salida = ".sello-plazas.cjs";
  try {
    writeFileSync(entrada, [
      'export * from "./lib/cursos/plazas/fuentes";',
      'export * from "./lib/cursos/plazas/emparejar";',
      'export * from "./lib/cursos/afiliados";',
      'export { provinciaEnTexto, fichaEnTexto } from "./lib/guzzi/plazas-cursos";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node",
      "--external:pg", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const fallos = [];
    const comprueba = (nombre, ok) => { if (!ok) fallos.push(nombre); };

    // Windows-1252: "Formación" con ó = 0xF3, que no es UTF-8 válido.
    const bytes = Uint8Array.from([...Buffer.from("nombre([{\"codigo\":\"1\",\"titulo\":\"Formaci", "latin1"), 0xF3,
      ...Buffer.from("n (SSCE01 - Especialidad completa)\",\"municipio\":\"BILBAO\",\"f_inicio\":\"22/01/2027\",\"f_fin\":\"26/04/2027\",\"horas\":\"150\",\"codprov\":\"48\",\"modalidad\":\"1\",\"url\":\"https://web.lanbide.eus/x\"}])", "latin1")]);
    const lan = m.leerLanbide(m.decodificar(bytes))[0];
    comprueba("Lanbide en Windows-1252", lan?.titulo.startsWith("Formación") && lan.inicio === "2027-01-22" && lan.provincia === "48" && lan.modalidad === "presencial");

    // SOC: mes/día/año y repetidos.
    const soc = m.sinRepetidos(m.leerSoc(JSON.stringify([
      { curs: "9", tipus: "Formació ocupacional", especialitat_formativa: "CONDUCCIÓ DE CARRETONS ELEVADORS", provincia_especialitat: "TARRAGONA", modalitat: "PRESENCIAL", data_inici: "06/29/2026", data_fi: "10/30/2026", hores: "60", web_centre: "info@centre.cat" },
      { curs: "9", tipus: "Formació ocupacional", especialitat_formativa: "Conducció de carretons elevadors", provincia_especialitat: "TARRAGONA", modalitat: "PRESENCIAL", data_inici: "06/29/2026", data_fi: "10/30/2026", hores: "60" },
    ])));
    comprueba("SOC mes/día/año, sin repetidos y correo fuera del campo web", soc.length === 1 && soc[0].inicio === "2026-06-29" && soc[0].provincia === "43" && soc[0].dirigido === "desempleados" && soc[0].email === "info@centre.cat" && soc[0].web === null);
    comprueba("una fecha imposible no se convierte en otra", m.fecha("31/02/2026", "dma") === null && m.fecha("13/45/2026", "mda") === null);

    // Consorci: CSV con comas dentro de comillas; mismo grupo con otra fecha = otra plaza.
    const csv = '"IDENTIFICADOR","NUM_GRUP","DENOMINACIO","MODALITAT","HORES","DATA_INICI","DATA_FINAL","CODI_MUNICIPI","NOM_MUNICIPI","WEB","EMAIL","TELÈFON"\n'
      + '"295782","9","Personal de control d\'accessos, nivell 1","Presencial","60","13/10/2026","03/11/2026","43155","TORTOSA","www.idfo.com","a@idfo.com","932689292"\n'
      + '"295782","9","Personal de control d\'accessos, nivell 1","Presencial","60","05/10/2026","27/10/2026","43155","TORTOSA","www.idfo.com","a@idfo.com","932689292"\n';
    const con = m.sinRepetidos(m.leerConsorci(csv));
    comprueba("Consorci: comas dentro de comillas y dos fechas = dos plazas", con.length === 2 && con[0].titulo.includes("nivell 1") && con[0].provincia === "43" && con[0].dirigido === "ocupados" && con[0].web === "https://www.idfo.com");

    // Navarra: 1/0.
    const nav = m.leerNavarra('_id,CODIGO,TITULO DEL CURSO,FECHA DE INICIO,FECHA DE FIN,DESEMPLEADOS,OCUPADOS,DESCRIPCION MODALIDAD\n1,16128,Conducción de Carretillas Elevadoras,09/11/2026,11/11/2026,1,0,Presencial\n');
    comprueba("Navarra con 1/0", nav[0]?.dirigido === "desempleados" && nav[0].provincia === "31");

    // Castilla y León: tildes rotas desde el origen, fecha solo en texto, enlace
    // a un servidor interno, y prácticas en empresas que no son cursos.
    const ecyl = m.leerEcyl(JSON.stringify([
      { identificador: "1", titulo: "FIRMA Y FACTURACIÃ\u0093N ELECTRÃ\u0093NICA", codigo_localidad: 9, localidad_: "Burgos",
        tipo_formacion: "TeleformaciÃ³n", fecha_de_inicio: null, fechas_de_desarrollo: "desde el 28 de octubre de 2026 (previsto) hasta el 20 de noviembre de 2026",
        duracion: "20 horas", colectivo_destinatario: ["Ocupado", "Desempleado"], lugar_de_celebracion: "ASOCIACION X, CL/ SAGRADA FAMILIA, 31, 09006 - BURGOS(BURGOS), Tfno: 664384569",
        enlace_al_contenido: "https://gestorcontenidos.jcyl.es/web/jcyl/Empleo/es/Plantilla100Detalle/1/Formacion/1/Propuesta" },
      { identificador: "2", titulo: "PNL A POC A POC. LOGOPEDIA", fecha_de_inicio: "2026-11-01" },
    ]));
    comprueba("Castilla y León: tildes, fecha en texto, enlace público y sin prácticas", ecyl.length === 1
      && ecyl[0].titulo === "Firma y facturación electrónica" && ecyl[0].inicio === "2026-10-28" && ecyl[0].fin === "2026-11-20"
      && ecyl[0].provincia === "09" && ecyl[0].modalidad === "online" && ecyl[0].dirigido === "todos" && ecyl[0].telefono === "664384569"
      && ecyl[0].url.startsWith("https://empleo.jcyl.es/"));

    // Emparejar con las fichas: castellano, catalán y exclusiones.
    comprueba("carretillas y carretons van a carretillero", m.fichasDePlaza("CONDUCCIÓN DE CARRETILLAS ELEVADORAS").includes("carretillero") && m.fichasDePlaza("Conducció de carretons elevadors").includes("carretillero"));
    comprueba("los cursos para profesores no van a competencias digitales", m.fichasDePlaza("COMPETENCIAS DIGITALES DOCENTES (SSCE17)").length === 0 && m.fichasDePlaza("Competencias digitales básicas").includes("competencias-digitales"));

    // Afiliados: nada de redirección abierta, y la comisión solo si hay plantilla.
    comprueba("la salida a cursos de pago solo va a sus dominios", m.destinoPermitido("coursera", "https://www.coursera.org/search?query=excel")
      && !m.destinoPermitido("coursera", "https://coursera.org.evil.com/") && !m.destinoPermitido("coursera", "http://www.coursera.org/")
      && !m.destinoPermitido("coursera", "https://evil.com/?u=coursera.org"));
    const sinCodigo = m.destinoFinal("coursera", "https://www.coursera.org/x", {});
    const conCodigo = m.destinoFinal("coursera", "https://www.coursera.org/x?a=1", { AFILIADO_COURSERA_PLANTILLA: "https://imp.i1.net/c/1/2/3?u={url}" });
    comprueba("el código de afiliado solo se pone si está configurado", !sinCodigo.conComision && sinCodigo.url === "https://www.coursera.org/x"
      && conCodigo.conComision && conCodigo.url === "https://imp.i1.net/c/1/2/3?u=" + encodeURIComponent("https://www.coursera.org/x?a=1"));

    // Guzzi: curso y provincia salen del mensaje.
    comprueba("Guzzi reconoce curso y provincia", m.fichaEnTexto("busco un curso de carretillero en Bilbao") === "carretillero"
      && m.provinciaEnTexto("busco un curso de carretillero en Bilbao") === "48" && m.provinciaEnTexto("curso de inglés en Molina de Segura") === "30");

    for (const f of fallos) console.log(`     ↳ falla: ${f}`);
    return fallos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar o ejecutar: ${e.message?.slice(0, 120)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

test("las plazas y el aviso de pago están en la ficha, y Guzzi y el centinela las usan", () => {
  const ficha = leerFuente("components/cursos/DetalleCurso.tsx");
  const chat = leerFuente("app/api/gusi/chat/route.ts");
  const centinela = leerFuente("app/api/admin/centinela/route.ts");
  const db = leerFuente("lib/cursos/plazas/db.ts");
  const sync = leerFuente("app/api/cursos/plazas/sync/route.ts");
  return ficha.includes("<PlazasCurso")
    && ficha.includes('rel="sponsored')
    && ficha.includes("puede recibir una comisión")
    && /preIntent === "buscar_cursos"[\s\S]{0,300}respuestaPlazasCurso/.test(chat)
    && centinela.includes("las plazas de cursos se actualizan cada día")
    // Una fuente caída no borra sus plazas: solo se borra lo que una fuente
    // que acaba de responder bien ya no trae.
    && db.includes("DELETE FROM curso_plaza WHERE fuente = $1 AND visto_en < $2")
    && /descargarFuente\(fuente\)[\s\S]{0,200}guardarFuente\(/.test(sync);
});

// La sincronización de plazas se puso primero en un workflow de GitHub, que en
// esta rama no se ejecuta nunca (scripts/vps/README.md). Tiene que estar en el
// crontab del servidor, activa (no comentada) y llamando al script versionado.
// La verificación de la web en Impact (afiliados de Coursera). Si alguien la
// quita "porque no se usa", Impact deja de reconocer la web y las comisiones
// pueden quedarse sin atribuir.
test("la portada lleva la verificación de Impact (afiliados de Coursera)", () =>
  /name="impact-site-verification"[\s\S]{0,200}value: "5475f2f2-412b-4825-a15f-84781f036795"/.test(leerFuente("app/layout.tsx")));

// ── AGENCIAS DE AU PAIR: REGISTROS OFICIALES (8 oct 2026) ─────────────
//
// La lista de agencias sale de los portales de ofertas, sin comprobar. El
// registro del IND neerlandés es una lista cerrada: la marca "registro
// oficial" solo puede salir con el nombre completo, nunca por parecerse
// ("Au Pair" a secas casaría con media lista).
test("las agencias de au pair se marcan como oficiales solo si están en el registro, por nombre completo", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-aupair-entrada.ts", salida = ".sello-aupair.cjs";
  try {
    writeFileSync(entrada, 'export { agenciaEnRegistro, REGISTROS_AU_PAIR } from "./lib/au-pair/registros-oficiales";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const casos = [
      [m.agenciaEnRegistro("Au Pair International B.V.", "NL"), true],
      [m.agenciaEnRegistro("Au Pair International", "nl"), true],
      [m.agenciaEnRegistro("Au Pair", "NL"), false],
      [m.agenciaEnRegistro("Agencia Falsa Au Pair B.V.", "NL"), false],
      [m.agenciaEnRegistro("Au Pair International B.V.", "DE"), null],
    ];
    const malos = casos.filter(([r, esperado]) => r !== esperado);
    const ruta = leerFuente("app/api/au-pair/agencias/route.ts");
    const pantalla = leerFuente("app/app/au-pair/page.tsx");
    return malos.length === 0 && m.REGISTROS_AU_PAIR.every(r => /^https:\/\//.test(r.url) && r.queSignifica.length > 40)
      && ruta.includes("registroOficial: r.country ? agenciaEnRegistro(r.company, r.country) : null")
      && pantalla.includes("¿Es de fiar esta agencia?");
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── CURSOS DE IDIOMA PARA QUIEN LLEGA (8 oct 2026) ────────────────────
//
// Casi nunca es igual para todos, y la diferencia suele ser ser de la UE o no.
// Cada ficha tiene que decir qué pasa si eres de la UE y salir de una página
// oficial; y los casos que más se confunden (Noruega, Francia, Alemania) no
// pueden aparecer como "gratis".
test("cada curso de idioma para inmigrantes dice qué pasa si eres de la UE y tiene fuente", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-idioma-entrada.ts", salida = ".sello-idioma.cjs";
  try {
    writeFileSync(entrada, 'export { CURSOS_IDIOMA } from "./lib/cursos/idioma-inmigrantes";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const { CURSOS_IDIOMA } = await import(`../${salida}`);
    const malas = CURSOS_IDIOMA.filter(c => !c.siEresDeLaUE || c.siEresDeLaUE.length < 40 || !/^https:\/\//.test(c.url) || !c.fuentes?.length).map(c => c.pais);
    const porPais = Object.fromEntries(CURSOS_IDIOMA.map(c => [c.pais, c]));
    const trampas = porPais.NO?.gratis === "no" && porPais.DE?.gratis !== "si" && /no es para ciudadanos de la UE/i.test(porPais.FR?.siEresDeLaUE ?? "");
    if (malas.length) console.log("     ↳ fichas incompletas: " + malas.join(", "));
    const lista = leerFuente("components/cursos/ListaCursos.tsx");
    return CURSOS_IDIOMA.length >= 13 && malas.length === 0 && trampas && lista.includes("cursoIdiomaDe(p.codigo)");
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── EL CV EN EL IDIOMA DEL PAÍS (8 oct 2026) ──────────────────────────
//
// Para quien se va fuera faltaba lo más útil: el CV en inglés, alemán,
// francés… Tres cosas que no pueden romperse: las diez plantillas tienen que
// salir enteras en el otro idioma (y idénticas en español); a la IA no se le
// manda ni nombre, ni teléfono, ni correo, ni empresas; y si la IA inventa un
// puesto, no llega al CV que se descarga.
test("el CV se traduce entero, sin mandar datos personales a la IA y sin aceptar inventos", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-cv-idioma-entrada.ts", salida = ".sello-cv-idioma.cjs";
  try {
    writeFileSync(entrada, 'export { generarCV, TEMPLATE_IDS } from "./lib/cv-generator/plantillas";\nexport { promptTraduccion, aplicarTraduccion } from "./lib/cv-generator/traducir";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const cv = { nombre: "Ana", email: "ana@correo.test", telefono: "600111222", ciudad: "Tudela", subtitulo: "Camarera", perfilProfesional: "Camarera con experiencia.",
      aptitudes: ["Atención"], idiomas: [{ nombre: "Español", nivel: 100 }, { nombre: "Inglés", nivel: 70 }],
      experiencia: [{ fechas: "2020 - Actualidad", puesto: "Camarera", empresa: "Bar Sol", descripcion: ["Servir mesas"] }], formacion: [{ titulo: "Hostelería", centro: "IES Sol" }] };
    const restos = /(>\s*(Experiencia laboral|Experiencia Laboral|Experiencia|Formación|Aptitudes|Habilidades|Idiomas|Contacto|Sobre mí|Mi perfil|Perfil profesional|Perfil)\s*<)|\b(Nativo|Avanzado|Intermedio|Nociones)\b|Básico|lang="es"/;
    const malasEn = m.TEMPLATE_IDS.filter(id => restos.test(m.generarCV({ ...cv, templateId: id, idioma: "en" })));
    const cambianEs = m.TEMPLATE_IDS.filter(id => m.generarCV({ ...cv, templateId: id }) !== m.generarCV({ ...cv, templateId: id, idioma: "es" }));
    const p = m.promptTraduccion(cv, "en");
    const privado = !/ana@correo\.test|600111222|Tudela|Bar Sol|IES Sol|"Ana"/.test(p);
    const inventa = m.aplicarTraduccion(cv, JSON.stringify({ experiencia: [{ puesto: "Waitress", fechas: "2020", descripcion: ["x"] }, { puesto: "CEO", fechas: "2010", descripcion: [] }] }), "en");
    const sinInventos = inventa && inventa.cv.experiencia.length === 1 && inventa.cv.experiencia[0].empresa === "Bar Sol" && inventa.cv.email === "ana@correo.test";
    const basura = m.aplicarTraduccion(cv, "Lo siento, no puedo ayudar con eso", "en") === null;
    if (malasEn.length) console.log("     ↳ plantillas con restos en español: " + malasEn.join(", "));
    if (cambianEs.length) console.log("     ↳ plantillas que cambian en español: " + cambianEs.join(", "));
    if (!privado) console.log("     ↳ el prompt lleva datos personales");
    const pantalla = leerFuente("app/app/curriculum/Content.tsx");
    // \r?: Content.tsx tiene saltos de línea de Windows (CRLF).
    const fnTraducir = (pantalla.match(/async function traducirCV\(\)[\s\S]*?\r?\n  \}\r?\n/) || [""])[0];
    const pantallaBien = pantalla.includes("traducidoHTML || mejoradoHTML || livePreviewHTML") && fnTraducir.includes("/api/cv/traducir") && !fnTraducir.includes("setForm(");
    const router = leerFuente("lib/ai/ai-router.ts");
    const margen = /tarea === "traducir-cv"[\s\S]{0,300}maxTokens: (\d+)/.exec(router);
    return malasEn.length === 0 && cambianEs.length === 0 && privado && sinInventos && basura && pantallaBien && margen && Number(margen[1]) >= 4000;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar o ejecutar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── OFERTAS DE LOS SERVICIOS PÚBLICOS DE EMPLEO (8 oct 2026) ──────────
//
// España tenía 65.124 ofertas de 2,8 millones, el 70 % de Adzuna y ninguna de
// los servicios públicos. Lanbide y el SEF de Murcia publican las suyas. Dos
// trampas que hay que cerrar: con una empresa inventada ("vía Lanbide") el
// proceso que deduce correos acabaría mandando CVs a Lanbide; y el correo que
// trae Murcia es de una oficina del SEF, solo para quien está inscrito fuera y
// con el DNI en el asunto: no puede ir al envío automático.
test("las ofertas públicas entran sin empresa inventada ni correo, y solo se retiran si la fuente respondió", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-ofertas-entrada.ts", salida = ".sello-ofertas.cjs";
  try {
    writeFileSync(entrada, 'export { leerLanbide, leerSefMurcia } from "./lib/job-search/ofertas-publicas";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--external:pg", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const lan = m.leerLanbide('cb([{"codigo":"1","desEmpleo":"CAMARERO/A","desPuesto":"Servicio en sala","pais":"ESPAÑA","provincia":"BIZKAIA","municipio":"BILBAO","fecPub":"08/10/2026","url":"https://web.lanbide.eus/x"}])');
    const mur = m.leerSefMurcia(JSON.stringify([{ numeroOferta: "9", fechaDeInicio: "08/10/2026", fechaDeFin: "13/10/2026", municipio: { municipio: "LORCA", provincia: { provincia: "MURCIA" } },
      descripcion: "ADMINISTRATIVO/A", adicionales: "Envíe su CV a oficina@sefcarm.es<BR/>- Atención al público", urlDetalles: "https://sefoficinavirtual.carm.es/x" }]));
    const lectores = lan[0]?.titulo === "Camarero/a" && lan[0].ciudad === "Bilbao" && lan[0].provincia === "Bizkaia"
      && mur[0]?.caduca?.toISOString() === "2026-10-13T23:59:00.000Z" && !("contactEmail" in mur[0]) && mur[0].descripcion.includes("\n- Atención")
      && !lan[0].empresa && !mur[0].empresa;
    const src = leerFuente("lib/job-search/ofertas-publicas.ts");
    const insert = (src.match(/INSERT INTO "JobListing"[\s\S]*?RETURNING/) || [""])[0];
    // 19 dic 2026: la empresa ya no va escrita a mano como '' porque Feina Activa
    // sí la dice; las fuentes que no la dicen siguen guardándola vacía.
    const sinEmpresaNiCorreo = /VALUES \(\$1, \$2, \$12,/.test(insert) && src.includes('(o.empresa ?? "")') && !insert.includes("contactEmail");
    // 19 dic 2026: tampoco se retira nada si alguna oferta no se pudo guardar (base cortada).
    const retiradaSegura = /if \(ofertas\.length < FUENTES\[fuente\]\.minimo \|\| fallidas > 0\)[\s\S]{0,200}retiradaOmitida: true/.test(src)
      && src.includes('REINTENTABLES = new Set(["57014"');
    const emails = leerFuente("scripts/vps/extract-emails-fast.sh");
    const cron = /^[^#].*sync-ofertas-publicas\.sh/m.test(leerFuente("scripts/vps/crontab.txt"));
    if (!lectores) console.log("     ↳ los lectores no dan lo esperado");
    if (!sinEmpresaNiCorreo) console.log("     ↳ el INSERT pone empresa o correo");
    return lectores && sinEmpresaNiCorreo && retiradaSegura && emails.includes("company != ''") && cron;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar o ejecutar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── FEINA ACTIVA Y ECYL (19 dic 2026) ──────────────────────────────────
//
// Cataluña (4.602 ofertas) y Castilla y León (1.282) publican sus ofertas en
// datos abiertos. Trampas: la "empresa" de Feina Activa a veces es la oficina
// del SOC o "Empresa sector…" (el extractor buscaría el correo de la
// administración); hay ofertas de Andorra y Países Bajos; y el conjunto de ECYL
// sigue listando ofertas retiradas cuya ficha da 404.
test("Feina Activa y ECYL entran sin empresas falsas, sin extranjeras y sin fichas muertas", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-fa-entrada.ts", salida = ".sello-fa.cjs";
  try {
    writeFileSync(entrada, 'export { leerFeinaActiva, leerEcyl, soloPublicadas } from "./lib/job-search/ofertas-publicas";\n'
      + 'export { servicioOficial, esCorreoDeServicioOficial } from "./lib/job-search/fuente-oficial";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--external:pg", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const ad = (id, company, postcode, extra = "") => `<ad><id>${id}</id><url>https://feinaactiva.gencat.cat/search/offers/detail/${id}</url>`
      + `<title>PEÓ D&apos;OBRA</title><content>Feines de peó</content><company>${company}</company><contract>Indefinit</contract>`
      + `<date>16/12/2026</date><city>SANT CUGAT DEL VALLÈS</city><region>BARCELONA</region><postcode>${postcode}</postcode>${extra}</ad>`;
    const fa = m.leerFeinaActiva("<ofertes><feinaactiva>"
      + ad("FA1", "Urucolzinc, SL", "08192", "<salaryMin>1500</salaryMin><salaryMax>1600</salaryMax>")
      + ad("FA2", "Oficina de Treball del SOC", "08290")
      + ad("FA3", "Empresa Sector Climatització", "17230")
      + ad("FA4", "Hotel X", "AD500")
      + "</feinaactiva></ofertes>");
    const feina = fa.length === 3 && fa[0].titulo === "Peó d'obra" && fa[0].empresa === "Urucolzinc, SL"
      && fa[0].salario === "1500 - 1600 €/mes" && fa[0].provincia === "Barcelona" && fa[0].descripcion.includes("Contrato: Indefinit")
      && fa[1].empresa === null && fa[2].empresa === null && !fa.some(o => o.id === "feina-activa-FA4");
    const ec = m.leerEcyl(JSON.stringify([
      { identificador: "1", titulo: "CAMAREROS, EN GENERAL", provincia: "León", fecha_publicacion: "2026-12-11", localidad_asset0: "León",
        descripcion: "<p>Llamar 600000000</p>", enlace_al_contenido: "https://empleo.jcyl.es/a" },
      { identificador: "2", titulo: "Albañil", provincia: "Otra", fecha_publicacion: "2026-12-11", descripcion: "", enlace_al_contenido: "https://empleo.jcyl.es/b" },
    ]));
    const ecyl = ec.length === 1 && ec[0].titulo === "Camareros, en general" && ec[0].publicada?.toISOString().startsWith("2026-12-11")
      && ec[0].descripcion === "Llamar 600000000" && !ec[0].empresa;
    const vivas = await m.soloPublicadas([{ url: "a" }, { url: "muerta" }, { url: "c" }], 2, async u => u !== "muerta");
    const filtra = vivas.map(o => o.url).join() === "a,c";
    const src = leerFuente("lib/job-search/ofertas-publicas.ts");
    const comprueba = /fuente === "ecyl" \? soloPublicadas\(/.test(src) && /res\.status !== 404/.test(src) && !/method:\s*"HEAD"/.test(src);
    const oficiales = m.servicioOficial("FEINA_ACTIVA")?.corto === "Feina Activa" && m.servicioOficial("ECYL")?.corto === "ECYL"
      && m.esCorreoDeServicioOficial("ecyldoctorfleming.ofertas@jcyl.es") && !m.esCorreoDeServicioOficial("rrhh@urucolzinc.com");
    if (!feina) console.log("     ↳ Feina Activa:", JSON.stringify(fa.map(o => [o.id, o.titulo, o.empresa, o.salario])));
    if (!ecyl) console.log("     ↳ ECYL:", JSON.stringify(ec));
    if (!filtra || !comprueba) console.log("     ↳ no se descartan las fichas muertas de ECYL");
    if (!oficiales) console.log("     ↳ no se tratan como servicio oficial");
    return feina && ecyl && filtra && comprueba && oficiales;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar o ejecutar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// Los servicios de empleo de los otros países estaban escritos pero no salían
// en ninguna página (la de cursos solo enseñaba el de España), el de Reino
// Unido llevaba "GB" cuando la app usa "UK", y a 19 de los 26 países no les
// correspondía ninguno. Ahora hay uno por país y se elige en /cursos.
//
// Salvo Venezuela y Nicaragua (6 nov 2026): de ninguno se ha podido comprobar
// una bolsa pública que funcione, y no se inventa (lib/cursos/plataformas.ts).
// La página dice "Todavía no tenemos el servicio oficial". Son esos dos y solo
// esos: cualquier otro país sin servicio sigue tumbando la prueba.
const SIN_BOLSA_COMPROBADA = ["VE", "NI"];
test("cada país de la app tiene su servicio oficial de formación (salvo los que no se han podido comprobar) y se puede elegir en /cursos", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-servicios-entrada.ts", salida = ".sello-servicios.cjs";
  try {
    writeFileSync(entrada, 'export { LISTA_PAISES } from "./lib/paises";\nexport { servicioEmpleoDe } from "./lib/cursos/plataformas";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const sin = m.LISTA_PAISES.filter(p => !m.servicioEmpleoDe(p.codigo) && !SIN_BOLSA_COMPROBADA.includes(p.codigo)).map(p => p.codigo);
    if (sin.length) console.log("     ↳ sin servicio: " + sin.join(", "));
    const lista = leerFuente("components/cursos/ListaCursos.tsx");
    const aviso = leerFuente("components/cursos/FormacionPorPais.tsx").includes("Todavía no tenemos el servicio oficial");
    return sin.length === 0 && m.LISTA_PAISES.length >= 26 && lista.includes("<FormacionPorPais") && aviso;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// De 32 personas con alerta, 23 no tenían oficio en ningún sitio: el correo
// no podía decirles qué curso les piden. Se pregunta al registrarse y llega
// hasta el correo de ofertas.
test("el oficio del registro se guarda y lo usa el correo de ofertas", () => {
  const registro = leerFuente("app/auth/registro/page.tsx");
  const bienvenida = leerFuente("lib/onboarding/dar-bienvenida.ts");
  const alertas = leerFuente("app/api/push/send-alerts/route.ts");
  return /data: \{[\s\S]{0,200}oficio:/.test(registro) && registro.includes('htmlFor="oficio"')
    && bienvenida.includes("meta.oficio") && bienvenida.includes("COALESCE(NULLIF($4, ''), user_contacts.oficio)")
    && /asegurarColumnaOficio\(pool\)[\s\S]{0,600}SELECT user_id, email, whatsapp_phone, whatsapp_alertas, full_name, oficio/.test(alertas)
    && alertas.includes("contact?.oficio?.trim()");
});

// ── LA WEB VUELVE SOLA Y, SI NO, ALGUIEN SE ENTERA (8 oct 2026) ───────
//
// El servidor se reinició por una actualización del núcleo y el contenedor de
// la app no volvió (sin política de reinicio): 7 horas de "Bad Gateway" sin que
// nadie lo supiera, porque el centinela vive dentro de la propia app.
test("la app vuelve sola tras un reinicio y un vigilante externo avisa si cae", () => {
  const deploy = leerFuente("build-deploy.sh");
  const vig = leerFuente("scripts/vps/vigilante-app.sh");
  const run = (deploy.match(/docker run -d --name buscaycurra-nextjs[\s\S]*?buscaycurra:latest/) || [""])[0];
  return run.includes("--restart unless-stopped") && run.includes("--init")
    && /^[^#].*vigilante-app\.sh/m.test(leerFuente("scripts/vps/crontab.txt"))
    && vig.includes('pgrep -of "^bash (.*/)?build-deploy\\.sh"')
    && vig.includes("--restart unless-stopped") && vig.includes("--init")
    && vig.includes("docker network connect easypanel-buscaycurra buscaycurra-nextjs")
    && vig.includes("ADMIN_EMAILS");
});

// 27 NOV 2026: un despliegue colgado 8 horas dejó callado al vigilante (salía
// sin mirar mientras hubiera uno), la app se quedó sin responder por la mañana
// y solo se levantó reiniciándola a mano. Y el mantenimiento de correos llegó
// hasta las 9:12 UTC con la base al 300 %. Probado en el servidor con una copia
// que miraba un puerto muerto: avisa, reinicia una vez y no repite.
test("el vigilante no se calla con un despliegue colgado, reinicia una vez y el mantenimiento para a las 6:30", () => {
  const vig = leerFuente("scripts/vps/vigilante-app.sh");
  const mant = leerFuente("scripts/vps/mantenimiento-emails.sh");
  const ok = {
    "solo espera a un despliegue de menos de 100 min": vig.includes('[ "$(ps -o etimes= -p "$DESPLIEGUE" | tr -d \' \')" -lt 6000 ] && exit 0'),
    "con el despliegue colgado no toca el contenedor": /if \[ -n "\$COLGADO" \]; then\r?\n {2}ACCION="ninguna:/.test(vig),
    "reinicia a la segunda vuelta y una sola vez": vig.includes('[ "${ANTES%%:*}" = "caida" ] && [ ! -f "$ESTADO.reiniciado" ]')
      && vig.includes("docker restart buscaycurra-nextjs") && (vig.match(/rm -f "\$ESTADO\.reiniciado"/g) || []).length === 2,
    "avisa si sigue caída tras reiniciar": vig.includes("BuscayCurra sigue caída después de reiniciarla"),
    "apunta la memoria": vig.includes(">> /root/memoria-app.log"),
    "el mantenimiento no empieza pasadas las 6:30 UTC": mant.includes("if (( 10#$(date -u +%H%M) >= 630 )); then"),
  };
  const malos = Object.entries(ok).filter(([, v]) => !v).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// ── CORREO DE LAS OFERTAS NUEVAS AL MOMENTO (20 dic 2026, pedido de Michel) ──
//
// El correo solo se recogía y repartía de madrugada: lo que entraba de día salía
// "Sin email aún" hasta el día siguiente (0 de cada 100 ofertas de España de las
// últimas 6 h tenían correo). Ahora cada 10 minutos, con los mismos SQL que el
// mantenimiento, sobre lo entrado en las últimas 6 h.
test("correo de las ofertas nuevas cada 10 minutos, con los mismos filtros que de madrugada", () => {
  const cron = leerFuente("scripts/vps/crontab.txt");
  const sh = leerFuente("scripts/vps/correos-nuevas.sh");
  const mant = leerFuente("scripts/vps/mantenimiento-emails.sh");
  const extraer = leerFuente("scripts/vps/extraer-desc.sql");
  const prop = leerFuente("scripts/vps/propagar-emails.sql");
  const cpe = leerFuente("scripts/vps/correo-por-empresa.sql");
  const ventana = `"createdAt" > now() - :'ventana'::interval`;
  const ok = {
    "en el crontab cada 10 min y sin pisarse": cron.includes("*/10 * * * * /usr/bin/flock -n /tmp/correos-nuevas.lock bash /root/correos-nuevas.sh"),
    "mira las ofertas de las últimas 6 h con el texto y su empresa": sh.includes('VENTANA="6 hours"') && sh.includes("< /root/extraer-desc.sql") && sh.includes("< /root/propagar-emails.sql"),
    "los dos SQL miran solo la ventana": extraer.includes(ventana) && prop.includes(ventana),
    "de madrugada, todas": (mant.match(/-v ventana='100 years'/g) || []).length === 2,
    "la tabla se rehace tras limpiar y antes de repartir": mant.indexOf("-f /cpe.sql") > mant.indexOf("-f /gen.sql") && mant.indexOf("-f /cpe.sql") < mant.indexOf("for i in $(seq"),
    "la tabla guarda los filtros de siempre": cpe.includes("HAVING count(DISTINCT lower(company)) > 80") && cpe.includes("'ver en oferta'") && cpe.includes("'superprof.com'"),
    "se cambia de golpe, sin dejar la tabla vacía": /BEGIN;\r?\nDROP TABLE IF EXISTS correo_por_empresa;\r?\nALTER TABLE correo_por_empresa_nueva RENAME TO correo_por_empresa;/.test(cpe),
    "reparte por empresa y país desde la tabla": prop.includes("JOIN correo_por_empresa m ON lower(j.company) = m.empresa AND lower(j.country) = m.pais"),
    "sin cruzar el índice de 'sin correo' (36 s → 11 s)": prop.includes(`AND COALESCE(j."contactEmail", '') = ''`),
  };
  const malos = Object.entries(ok).filter(([, v]) => !v).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// ── SIN CORREO, DIRECTO A LA OFERTA (20 dic 2026, pedido de Michel) ──────────
//
// La tarjeta y la ficha enseñaban «Enviar CV» y, al no haber correo, «Guarda esta
// oferta y te avisamos cuando lo encontremos», y nadie avisaba. Ahora, sin correo,
// el botón es «Inscribirme en la oferta» y lleva a la oferta original.
test("sin correo de la empresa, tarjeta y ficha llevan directo a inscribirse en la oferta", () => {
  const tarjeta = leerFuente("components/JobCard.tsx");
  const ficha = leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx");
  const ok = {
    "tarjeta": tarjeta.includes("const sinCorreo = (!emailEmpresa || correoNoSirve) && /^https?:\\/\\//i.test(url || \"\");") && tarjeta.includes("const aWeb = !!oficial || portal || sinCorreo;"),
    "ficha (menos au pair)": ficha.includes("const sinCorreo = (!oferta.email_empresa || correoNoSirve) && !!oferta.url && !esAuPair;") && ficha.includes("const aWeb = !!oficial || portal || sinCorreo;"),
    "ni rastro del «te avisamos» que no avisaba": !/te avisamos cuando lo encontremos/.test(tarjeta + ficha),
    "Guardados recibe el correo (si no, ninguna guardada dejaba enviar el CV)": leerFuente("app/api/jobs/detail/route.ts").includes("...(correo ? { emailEmpresa: correo,"),
    "si al enviar el correo no sirve, el botón pasa a inscribirse": [tarjeta, ficha].every((t) => t.includes("setCorreoNoSirve(true)")) && leerFuente("app/api/cv-sender/send/route.ts").includes("correoNoSirve: true"),
  };
  const malos = Object.entries(ok).filter(([, v]) => !v).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// ── RASTREADOR DE EMPRESAS (20 dic 2026, lo programó Copilot y lo revisó Claude) ──
//
// Busca el correo de las empresas que no tenemos. Probado con --prueba contra 100
// empresas reales: los correos malos que salieron (airesacondicionados@obramat.es,
// name@capgemini.com, contacto-ecuador@salesland.net, contact@milliman.com) tienen
// su prueba en scripts/vps/rastreador-empresas.test.mjs.
test("rastreador de empresas: sus pruebas en verde, psql por la entrada y sin dar correos sin comprobar", async () => {
  const { execFileSync } = await import("node:child_process");
  const r = leerFuente("scripts/vps/rastreador-empresas.js");
  const cron = leerFuente("scripts/vps/crontab.txt");
  let pruebas = false;
  try {
    execFileSync(process.execPath, ["--test", "scripts/vps/rastreador-empresas.test.mjs"], { stdio: "pipe" });
    pruebas = true;
  } catch { /* alguna falla */ }
  const ok = {
    "sus pruebas pasan": pruebas,
    "en el crontab cada 30 min y sin pisarse": cron.includes("*/30 * * * * /usr/bin/flock -n /tmp/rastreador-empresas.lock nice -n 19 node /root/rastreador-empresas.js 50"),
    "el SQL va por la entrada (con -c psql no sustituye :'empresa')": r.includes("input: sql") && !/args\.push\('-c'/.test(r),
    "sin comprobador no guarda": r.includes("if (typeof options.credibilityFn !== 'function')"),
    "ni Google ni buscadores": !/google\.|bing\.com|duckduckgo/i.test(r),
    "reparte lo hallado a las ofertas nuevas de esa empresa": r.includes("INSERT INTO correo_por_empresa"),
  };
  const malos = Object.entries(ok).filter(([, v]) => !v).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// ── ALERTAS DE CURSOS QUE LLEGAN DE VERDAD (8 oct 2026) ───────────────
//
// No se había mandado ni una: solo estaban en un workflow de GitHub que en esta
// rama no corre. Y al activarlas apareció lo peligroso: salían por sendEmail
// (sin mirar el presupuesto diario) con un tope de 200 por pasada, el doble de
// lo que deja Resend en un día. Una pasada así deja sin confirmación de
// registro a quien se apunte esa tarde. Ahora: cron, presupuesto, 40 por
// pasada, baja de un clic, y solo se marca como avisado si el correo salió.
test("las alertas de cursos salen por cron, con presupuesto diario y baja de un clic", () => {
  const ruta = leerFuente("app/api/cursos/alertas/route.ts");
  const correo = leerFuente("lib/email/smtp-sender.ts");
  const ini = correo.indexOf("export async function sendCursoAlertaEmail");
  const fn = correo.slice(ini, correo.indexOf("\n}\n", ini));
  const tope = Number((ruta.match(/const MAX_CORREOS = (\d+)/) || [])[1] || 999);
  return /^[^#].*alertas-cursos\.sh/m.test(leerFuente("scripts/vps/crontab.txt"))
    && leerFuente("scripts/vps/alertas-cursos.sh").includes("/api/cursos/alertas")
    && tope <= 50
    && ruta.includes("quedaSitioParaLoQuePuedeEsperar()")
    && /if \(!salio\) \{ fallidos\+\+; continue; \}/.test(ruta)
    && fn.includes("enviarCorreo(") && fn.includes("puedeEsperar: true") && fn.includes("bajaUrl")
    && !fn.includes("await sendEmail(");
});

// 29 DIC 2026. Desde el 16 nov las alertas de cursos daban HTTP 500: contar
// TODAS las ofertas de un puesto común en España tarda más de un minuto.
test("las alertas de cursos cuentan con tope y un curso que falla no para a los demás", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-cuantas-ofertas.cjs";
  execFileSync("npx", ["esbuild", "lib/cursos/cuantas-ofertas.ts", "--format=cjs", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
  const { cuantasOfertas, TOPE_OFERTAS } = (await import(`../${salida}`)).default;
  unlinkSync(salida);
  const ruta = leerFuente("app/api/cursos/alertas/route.ts");
  return cuantasOfertas(1) === "1 oferta" && cuantasOfertas(TOPE_OFERTAS) === `${TOPE_OFERTAS} ofertas`
    && cuantasOfertas(TOPE_OFERTAS + 1) === `Más de ${TOPE_OFERTAS} ofertas`
    && ruta.includes("LIMIT ${TOPE_OFERTAS + 1}") && ruta.includes("consultaConMargen(")
    && /catch \(e\) \{[\s\S]{0,200}cursosConError\.add\(aviso\.curso_slug\);\s*continue;/.test(ruta);
});

// 29 DIC 2026. 18 horas sin que saliera un correo, y el aviso iba por correo.
test("si el correo deja de salir, se avisa por la campana y el móvil", () => {
  const ruta = leerFuente("app/api/admin/correo-vivo/route.ts");
  return /^25 \* \* \* \* .*correo-vivo\.sh/m.test(leerFuente("scripts/vps/crontab.txt"))
    && leerFuente("scripts/vps/correo-vivo.sh").includes("/api/admin/correo-vivo")
    && ruta.includes('from("notificaciones").insert') && ruta.includes("sendPush(")
    && !/smtp-sender|enviarCorreo|sendEmail/.test(ruta);
});

test("el correo de ofertas recomienda el curso del oficio, bien y sin colar HTML", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-curso-puesto-entrada.ts";
  const salida = ".sello-curso-puesto.cjs";
  try {
    writeFileSync(entrada, [
      'export { cursoParaPuesto } from "./lib/cursos/curso-para-puesto";',
      'export { enlaceBajaAviso, firmaBajaAvisoValida } from "./lib/cursos/baja-aviso";',
    ].join("\n"));
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node",
      "--external:pg", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const habiaSecreto = !!process.env.ADMIN_SECRET;
    if (!habiaSecreto) process.env.ADMIN_SECRET = "secreto-de-prueba-del-sello";
    const m = await import(`../${salida}`);
    const casos = [
      ["camarero", "manipulador-alimentos"], ["Camarera de sala", "manipulador-alimentos"],
      ["Gerocultora", "atencion-sociosanitaria-instituciones"], ["Mozo de almacén", "carretillero"],
      ["conductora de autobús", "cap-conductor-profesional"],
      // Estricto: un taxista no necesita el CAP, y un programador no necesita nada de esto.
      ["conductor", null], ["programador", null],
    ];
    const malos = casos.filter(([p, esperado]) => (m.cursoParaPuesto(p)?.slug ?? null) !== esperado);
    for (const [p, e] of malos) console.log(`     ↳ "${p}" debería dar ${e} y da ${m.cursoParaPuesto(p)?.slug ?? null}`);
    const url = new URL(m.enlaceBajaAviso("123"));
    const firmaBuena = m.firmaBajaAvisoValida("123", url.searchParams.get("t")) && !m.firmaBajaAvisoValida("124", url.searchParams.get("t"));
    if (!habiaSecreto) delete process.env.ADMIN_SECRET;
    if (!firmaBuena) console.log("     ↳ la firma de baja del aviso no protege el id");
    // El oficio sale del CV, que escribe el usuario: dentro del HTML va escapado.
    const correo = leerFuente("lib/email/smtp-sender.ts");
    const escapado = correo.includes("escaparHtml(curso.puesto") && correo.includes("escaparHtml(curso.nombre)");
    if (!escapado) console.log("     ↳ el oficio del CV entra en el correo sin escapar");
    const ruta = leerFuente("app/api/push/send-alerts/route.ts");
    const espaciado = ruta.includes("curso-en-alerta:") && /14 \* 86400/.test(ruta) && ruta.includes("fichasDePlaza(cv.texto)");
    if (!espaciado) console.log("     ↳ la recomendación del curso no se espacia o se repite a quien ya lo tiene");
    return malos.length === 0 && firmaBuena && escapado && espaciado;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar o ejecutar: ${e.message?.slice(0, 120)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// globals.css fuerza "padding: 10px 14px !important" a todo input de búsqueda,
// así que pl-10 no hacía nada y la lupa del catálogo de cursos tapaba el texto
// (visto en una captura en móvil el 8 oct 2026). Los buscadores con lupa
// necesitan la clase que gana a esa regla.
test("los buscadores de cursos con lupa no la ponen encima del texto", () =>
  /input\[type="search"\]\.input-con-icono\s*\{[^}]*padding-left:\s*\d+px\s*!important/.test(leerFuente("app/globals.css"))
  && leerFuente("components/cursos/CatalogoCursos.tsx").includes("input-con-icono")
  && leerFuente("components/cursos/PlazasCurso.tsx").includes("input-con-icono"));

test("las plazas de cursos se sincronizan desde el crontab del servidor", () =>
  /^[^#].*sync-plazas-cursos\.sh/m.test(leerFuente("scripts/vps/crontab.txt"))
  && leerFuente("scripts/vps/sync-plazas-cursos.sh").includes("/api/cursos/plazas/sync"));

// ── GOOGLE: JOBPOSTING SIN EMPRESA (10 oct 2026) ──────────────────────
//
// Search Console avisó de un error crítico: "Falta el campo name (en
// hiringOrganization)". 6.316 ofertas de España no tienen empresa real (las de
// Lanbide y SEF Murcia, y rellenos como "Empresa"), y todas declaraban país
// "ES" aunque fueran de Alemania. Sin empresa real no se marca la oferta; con
// ella, el país es el suyo. Y las de los servicios públicos se solicitan en su
// web: el CV no puede acabar en un correo deducido de la administración.
test("JobPosting solo con empresa real y país de la oferta; ofertas oficiales por su web", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-jobposting-entrada.ts", salida = ".sello-jobposting.cjs";
  try {
    writeFileSync(entrada, 'export { jobPostingDe } from "./lib/seo/job-posting";\nexport { servicioOficial, esCorreoDeServicioOficial } from "./lib/job-search/fuente-oficial";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const base = { title: "Camarero", description: "Turno de tarde", city: "Bilbao", province: "Bizkaia", createdAt: "2026-10-01T00:00:00Z" };
    const buena = m.jobPostingDe({ ...base, company: "Bar Pepe", country: "de" });
    const reino = m.jobPostingDe({ ...base, company: "Pub Ltd", country: "uk" });
    const sinEmpresa = [m.jobPostingDe({ ...base, company: "", country: "es" }), m.jobPostingDe({ ...base, company: "Empresa", country: "es" }),
      m.jobPostingDe({ ...base, company: "  Ver en oferta ", country: "es" }), m.jobPostingDe({ ...base, company: null, country: "es" })];
    const okSchema = buena?.hiringOrganization?.name === "Bar Pepe" && buena.jobLocation.address.addressCountry === "DE"
      && reino?.jobLocation.address.addressCountry === "GB" && sinEmpresa.every(x => x === null)
      && m.jobPostingDe({ ...base, company: "Bar Pepe", country: null }) === null;
    if (!okSchema) console.log("     ↳ el JobPosting sale sin empresa o con el país equivocado");
    // 31 dic 2026: 31.389 ofertas vivas decían "España" como ciudad.
    const localidad = (city, country) => m.jobPostingDe({ ...base, company: "Bar Pepe", city, country })?.jobLocation.address.addressLocality;
    const okCiudad = localidad("España", "es") === undefined && localidad("Alemania", "de") === undefined
      && localidad("", "es") === undefined && localidad("Bilbao", "es") === "Bilbao" && localidad("Tudela, Navarra", "es") === "Tudela, Navarra";
    if (!okCiudad) console.log("     ↳ el JobPosting da el país como si fuera la ciudad, o pierde la ciudad buena");
    const okOficial = m.servicioOficial("LANBIDE")?.corto === "Lanbide" && m.servicioOficial("ADZUNA_ES") === null
      && m.esCorreoDeServicioOficial("empleo@web.lanbide.eus") && m.esCorreoDeServicioOficial("empleo@sefoficinavirtual.carm.es")
      && !m.esCorreoDeServicioOficial("rrhh@empresa-lanbide.es");
    if (!okOficial) console.log("     ↳ no se reconocen las ofertas o los correos de los servicios públicos");
    const publica = leerFuente("app/empleo/oferta/[id]/page.tsx");
    const app = leerFuente("app/app/ofertas/[id]/page.tsx");
    const paginas = publica.includes("jobPostingDe(row)") && app.includes("jobPostingDe(row)")
      && !/addressCountry:\s*"ES"/.test(publica + app) && !app.includes('employmentType = "FULL_TIME"')
      && /\{jobPostingSchema && \(/.test(publica) && /\{jobPostingSchema && \(/.test(app);
    if (!paginas) console.log("     ↳ alguna página de oferta no usa lib/seo/job-posting.ts");
    const botones = leerFuente("components/JobCard.tsx").includes("Inscribirme en {oficial.corto}")
      && leerFuente("app/app/ofertas/[id]/OfertaDetalleClient.tsx").includes("Inscribirme en {oficial.corto}")
      && publica.includes("Inscribirme en {oficial.corto}")
      && leerFuente("lib/cv-sender/direccion-segura.ts").includes("if (esCorreoDeServicioOficial(email))");
    if (!botones) console.log("     ↳ las ofertas oficiales siguen ofreciendo enviar el CV por correo");
    return okSchema && okCiudad && okOficial && paginas && botones;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── AUDITORÍA PARA CEIN (10 oct 2026) ─────────────────────────────────
//
// La web se va a enseñar a un jurado. Lo que dice tiene que poder demostrarse:
// con 0 suscriptores no hay plan "más popular" ni "más elegido", y con un
// centenar de usuarios no hay "miles". Los Términos decían 2 envíos al día
// (Free) y 10 (Pro) cuando lo real y lo anunciado en /precios es 3 y 50.
test("la web no afirma lo que no se puede demostrar y los Términos dicen los límites reales", () => {
  const textos = ["app/(home)/page.tsx", "app/precios/page.tsx", "app/app/page.tsx", "app/sobre-nosotros/page.tsx"]
    .map(leerFuente).join("\n");
  const falsas = [/M[aá]s elegido/, /M[aá]s popular/, /Miles de personas/i, /miles de usuarios/i].filter(r => r.test(textos));
  if (falsas.length) console.log(`     ↳ siguen afirmaciones sin respaldo: ${falsas.join(", ")}`);
  const terminos = leerFuente("app/terminos/page.tsx");
  const tabla = terminos.includes("LIMITS.free.enviosCVDia") && terminos.includes("LIMITS.esencial.enviosCVDia")
    && terminos.includes("LIMITS.pro.enviosCVDia") && !/>\s*(2|10) CVs \/ día\s*</.test(terminos);
  if (!tabla) console.log("     ↳ la tabla de los Términos no sale de lib/plan-limits.ts");
  return falsas.length === 0 && tabla;
});

// Las diez pantallas de arranque de iPhone que declara el layout daban 404.
test("existen todas las imágenes que el layout declara (iconos y pantallas de arranque)", async () => {
  const { existsSync } = await import("node:fs");
  const rutas = [...leerFuente("app/layout.tsx").matchAll(/href="(\/[^"]+\.(?:png|jpg|svg|webp|ico))"/g)].map(m => m[1]);
  const faltan = rutas.filter(r => !existsSync("public" + r));
  if (faltan.length) console.log(`     ↳ faltan: ${faltan.slice(0, 4).join(", ")}`);
  return rutas.length > 5 && faltan.length === 0;
});

// Un único fallo de Adzuna se repetía en cada pasada del sincronizador
// durante días porque el contador no se vaciaba nunca.
test("el sincronizador olvida los fallos ya contados tras cada pasada", () =>
  /delete fallosPorFuente\[f\]/.test(leerFuente("lib/job-search/sync-worker.ts"))
  && /poweredByHeader:\s*false/.test(leerFuente("next.config.ts")));

// Lo que la web dice que hace tiene que hacerlo. Revisado contra el código el
// 10 oct 2026: la IA escribe una CARTA por empresa (no adapta el CV), el envío
// sale en horario laboral (no "a la hora de actividad de cada empresa"), el CV
// se traduce a 6 idiomas (no "12"), y las estadísticas de "la verdad
// incómoda" estaban mal atribuidas (el 78 % de "Adecco" es de Indeed y mide
// otra cosa). Tampoco hay fuente para "InfoJobs Premium cuesta 39 €".
test("las funciones y cifras que anuncia la web coinciden con el código y tienen fuente", async () => {
  const paginas = ["app/(home)/page.tsx", "app/auth/login/page.tsx", "app/auth/registro/page.tsx", "app/empleo/page.tsx",
    "app/sobre-nosotros/page.tsx", "app/app/page.tsx", "lib/datos-reales.ts", "lib/guzzi/prompts.ts", "app/layout.tsx",
    "public/manifest.json", "lib/guzzi-limits.ts", "app/trabajar-en/page.tsx", "lib/funciones.ts", "lib/guias/contenido.ts"].map(leerFuente).join("\n");
  const prohibidas = [/12 idiomas y adapta/, /descartan (al|el) 75/, /El 75% de los CVs/, /8:32/, /hora de actividad de cada empresa/,
    /Primero en la bandeja/, /\(inútil\)/, /InfoJobs Premium cuesta/, /1 de cada 5 titulados/, /fuente: "Adecco Spain"/,
    /adapta tu CV a cada (oferta|empresa)/, /CV adaptado (por IA )?a cada empresa/, /49 países/,
    /primer agente IA/i, /busca, adapta y env[ií]a/, /No hay otro sistema igual/, /19 países/,
    /CV adaptado con IA/, /adapta tu CV y env[ií]a/, /tu CV adaptado por ti/, /adapta a la oferta/, /adaptar tu CV a una oferta concreta/,
    /Pipeline de candidaturas\\n\\n/];
  const quedan = prohibidas.filter(r => r.test(paginas));
  if (quedan.length) console.log(`     ↳ sigue: ${quedan.map(String).join(", ")}`);
  // El texto del porcentaje de email tiene que salir del porcentaje medido.
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const { execFileSync } = await import("node:child_process");
  const entrada = ".sello-datos-entrada.ts", salida = ".sello-datos.cjs";
  let cuadra = false;
  try {
    writeFileSync(entrada, 'export { DATOS } from "./lib/datos-reales";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const { DATOS } = await import(`../${salida}`);
    cuadra = DATOS.conEmailTexto === `${Math.floor(DATOS.porcentajeConEmail / 10)} de cada 10` && !("precioInfoJobsPremium" in DATOS);
    if (!cuadra) console.log(`     ↳ "${DATOS.conEmailTexto}" no cuadra con el ${DATOS.porcentajeConEmail} %`);
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
  return quedan.length === 0 && cuadra;
});

// 31 dic 2026: del 30 nov al 31 dic /auth/ y /app/ estuvieron abiertas a Google
// para que viera el noindex, y descartó 69.040 pantallas de registro (una por
// oferta) con 174.000 ofertas en cola. Cerradas para todos, y los enlaces de
// las páginas públicas al registro, con nofollow para que no las descubra.
test("Google no gasta visitas en las pantallas de registro: /app/, /auth/ y /api/ cerradas y enlaces nofollow", () => {
  const robots = leerFuente("public/robots.txt").replace(/\r/g, "");
  const grupo = (ua) => {
    const i = robots.indexOf(`User-agent: ${ua}\n`);
    const resto = robots.slice(i + 1);
    const fin = resto.search(/\nUser-agent:|\nSitemap:/);
    return i < 0 ? "" : resto.slice(0, fin < 0 ? resto.length : fin).split("\n").filter((l) => !l.startsWith("#")).join("\n");
  };
  const google = grupo("Googlebot"), todos = grupo("*");
  const cerradas = [google, todos].every((g) => ["app\\/", "auth\\/", "api\\/", "admin"].every((r) => new RegExp(`^Disallow: \\/${r}$`, "m").test(g)));
  if (!cerradas) console.log("     ↳ robots.txt deja abierta alguna ruta privada");
  const sueltos = ["app/empleo/oferta/[id]/page.tsx", "app/empleo/[puesto]/[ciudad]/page.tsx"].flatMap((f) =>
    leerFuente(f).split(/<Link\s/).slice(1).map((t) => t.slice(0, 260)).filter((t) => /^\s*href=\{`\/(auth|app)\//.test(t) && !t.includes('rel="nofollow"')).map(() => f));
  if (sueltos.length) console.log(`     ↳ enlaces al registro sin nofollow: ${sueltos.join(", ")}`);
  return cerradas && sueltos.length === 0
    && /robots:\s*\{[^}]*index:\s*false/.test(leerFuente("app/auth/layout.tsx"));
});

// El panel de métricas salía como "index, follow" y robots.txt no lo cerraba.
test("el panel interno no se indexa: noindex y fuera de robots para todos los bots", () => {
  const robots = leerFuente("public/robots.txt");
  const layout = leerFuente("app/admin/layout.tsx");
  return (robots.match(/^Disallow: \/admin\r?$/gm) || []).length === 2
    && /robots:\s*\{\s*index:\s*false/.test(layout);
});

// Lo que la auditoría con navegador (308 páginas, 10 oct 2026) vio fallar:
// un 406 de Supabase al abrir Guzzi sin conversación previa, "Sin resultados"
// en la página de candidatos cuando lo que pasaba era que no había sesión, el
// GPS bloqueado por nuestra propia cabecera, y páginas de 9,5 s en la primera
// visita tras cada despliegue.
test("lo que falló en la auditoría con navegador sigue arreglado", () => {
  const chat = leerFuente("components/GusiChat.tsx");
  const conv = /from\("gusi_conversations"\)[\s\S]{0,400}?\n\s*\.(maybeSingle|single)\(\);/.exec(chat);
  const candidatos = leerFuente("app/empresas/candidatos/page.tsx");
  const login = leerFuente("app/auth/login/page.tsx");
  const cabeceras = leerFuente("next.config.ts");
  const buscar = leerFuente("app/app/buscar/page.tsx");
  const deploy = leerFuente("build-deploy.sh");
  const checks = {
    "Guzzi carga la conversación con maybeSingle": conv?.[1] === "maybeSingle",
    "candidatos pide entrar si la API da 401": candidatos.includes("setNecesitaEntrar(res.status === 401)"),
    "el login vuelve a /empresas/candidatos y a nada más fuera de /app/": login.includes('destino === "/empresas/candidatos"') && !/destino\.startsWith\("\/(?!app\/)/.test(login),
    "GPS permitido para la propia web": /geolocation=\(self\)/.test(cabeceras),
    "el buscador no pide GPS al abrir": !buscar.includes("navigator.geolocation") && !buscar.includes("nominatim"),
    "el despliegue precalienta el sitemap": /setsid timeout \d+ bash -c[\s\S]*sitemap\.xml/.test(deploy),
    // "enfermera" en Alemania: 19 s y corte por statement_timeout. El país va
    // por su índice y un puesto conocido se busca solo en el título (2,4 s).
    "el buscador filtra el país por índice": !/"country" ILIKE/.test(leerFuente("app/api/jobs/search/route.ts"))
      && /lower\("country"\) = lower\(\$\$\{idx\}\)/.test(leerFuente("app/api/jobs/search/route.ts")),
    "un puesto conocido no se busca en company": /esPuestoConocido \? `title ~\* \$\$\{i\}`/.test(leerFuente("app/api/jobs/search/route.ts")),
    // Guzzi: "enfermera en Alemania" sin ciudad leía la descripción de todo el
    // país (22 s, corte a los 15 y "no me sale nada"); con ciudad, la pasada por
    // descripción recorría 3,6 M de filas por el OR del país (21 s).
    "Guzzi sin ciudad busca solo en el título": (() => {
      const g = leerFuente("app/api/gusi/chat/route.ts");
      const sinCiudad = g.slice(g.indexOf("// No city: just strategy 3"), g.indexOf("// -- Estrategia 4"));
      return sinCiudad.includes("AND title ~* $1") && !sinCiudad.includes("LOWER(description) LIKE");
    })(),
    // "Camarero en Pamplona" → "Operario puente grúa + carretilla": el bucle
    // de sinónimos se quedaba siempre con la primera entrada (carretillero).
    "Guzzi usa los sinónimos del puesto pedido, no los del primero del diccionario": (() => {
      const g = leerFuente("app/api/gusi/chat/route.ts");
      return !g.includes("syns.some(s => queryNorm.includes(s)) || enOtrosIdiomas.length > 1")
        && g.includes("const entradaEs = Object.entries(SINONIMOS_PUESTO).find(");
    })(),
    "Guzzi solo mira la descripción en España y por el índice del país":
      /if \(r\.rows\.length === 0 && isoCode === "ES"\) \{\s*r = await pool\.query\(consulta\("LOWER\(title\) LIKE \$1 OR LOWER\(description\) LIKE \$1", true\)/
        .test(leerFuente("app/api/gusi/chat/route.ts")),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// ── 12 OCT 2026: ALERTAS, AU PAIR, GOOGLE Y CURSOS SEGÚN EL CV ─────────
//
// En el perfil solo se podían QUITAR alertas de empleo; crear una exigía ir al
// buscador. Los avisos de cursos (otra cosa) no salían en ningún sitio.
test("el perfil deja añadir y quitar alertas de empleo y, aparte, avisos de cursos", () => {
  const alertas = leerFuente("components/MisAlertas.tsx");
  const api = leerFuente("app/api/jobs/alertas/route.ts");
  const cursos = leerFuente("components/MisAvisosCursos.tsx");
  const perfil = leerFuente("app/app/perfil/page.tsx");
  const aviso = leerFuente("app/api/cursos/aviso/route.ts");
  const ok = {
    "añadir alerta": alertas.includes('method: "POST"') && alertas.includes("Añadir alerta") && alertas.includes('method: "DELETE"'),
    "tope de alertas": /MAX_ALERTAS = \d+/.test(api) && api.includes(">= MAX_ALERTAS"),
    "avisos de cursos en el perfil": perfil.includes("<MisAvisosCursos />") && perfil.includes("<MisAlertas />"),
    "lista de avisos de cursos": aviso.includes("if (!slug) {") && cursos.includes("Añadir aviso") && cursos.includes("cambiar(a.slug, false)"),
  };
  const malos = Object.entries(ok).filter(([, v]) => !v).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// La familia recibe un PDF que monta el servidor; la pantalla solo enseñaba el
// texto de la carta. Y todo salía como "Au Pair" aunque fuera Live-in Nanny.
test("au pair: se ve el perfil tal cual lo recibe la familia, sin gastar cupo, y con su rol", () => {
  const ruta = leerFuente("app/api/au-pair/send/route.ts");
  const pagina = leerFuente("app/app/au-pair/page.tsx");
  const ok = {
    "soloVer devuelve el HTML del PDF": /if \(soloVer\) \{\s*return NextResponse\.json\(\{ html: htmlPerfil/.test(ruta),
    "ver no gasta cupo": ruta.includes("if (!soloVer && (enviadosHoy || 0) >= limiteHoy)"),
    "rol de la persona": ruta.includes('body.modo === "live_in_nanny" ? "Live-in Nanny" : "Au Pair"') && !ruta.includes("`Au Pair Application — ${userName}"),
    "botón y ventana": pagina.includes("Ver mi perfil tal cual lo recibirán") && pagina.includes("srcDoc={perfilFinal}") && pagina.includes("soloVer: true, modo"),
    "se guarda antes de ver": pagina.includes("if (!(await guardar())) return;"),
  };
  const malos = Object.entries(ok).filter(([, v]) => !v).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// 31 dic 2026: la ficha pública solo miraba la fecha, y 4.344 ofertas que la
// fuente ya había quitado (isActive = false) salían abiertas, con botón de
// enviar el CV y marcadas para Google como vivas.
test("la ficha pública trata como cerrada la oferta que la fuente ha retirado, y no la marca para Google", () => {
  const f = leerFuente("app/empleo/oferta/[id]/page.tsx").replace(/\r/g, "");
  const cuerpo = f.match(/function estaCerrada\([^)]*\): boolean \{\s*return ([\s\S]*?);\n\}/)?.[1];
  if (!cuerpo) { console.log("     ↳ no está estaCerrada()"); return false; }
  const cerrada = new Function("o", `return ${cuerpo}`);
  const manana = new Date(Date.now() + 864e5), ayer = new Date(Date.now() - 864e5);
  const casos = cerrada({ isActive: false, expiresAt: manana }) === true && cerrada({ isActive: true, expiresAt: ayer }) === true
    && cerrada({ isActive: true, expiresAt: manana }) === false && cerrada({ isActive: true, expiresAt: null }) === false
    && cerrada({ isActive: null, expiresAt: null }) === false;
  return casos && (f.match(/const caducada = estaCerrada\(row\);/g) || []).length === 2
    && (f.match(/"isActive"[^`]*FROM "JobListing"/g) || []).length === 2
    && f.includes("caducada ? null : jobPostingDe(row)");
});

// Search Console, 12 oct 2026: "Excluida por una etiqueta noindex" en páginas
// del sitemap. Eran ofertas que caducaban antes de que Google pasara.
test("el sitemap de ofertas no da ofertas que vayan a caducar antes de que Google pase", () => {
  const s = leerFuente("app/sitemap-ofertas.xml/route.ts");
  // Y el índice no devuelve 503 si el recuento tarda (recién desplegado).
  const sinCaida = s.includes('total = Number(await cacheGet("sitemap-ofertas:total")) || null;')
    && s.includes("const paginas = total === null ? 4 :");
  if (!sinCaida) console.log("     ↳ si el recuento falla, el índice del sitemap devuelve 503");
  return sinCaida && /VIVA_AL_RASTREAR = `\("expiresAt" IS NULL OR "expiresAt" > NOW\(\) \+ INTERVAL '\d+ days'\)`/.test(s)
    && (s.match(/AND \$\{VIVA_AL_RASTREAR\}/g) || []).length === 1
    && /ORDER BY "createdAt" DESC NULLS LAST/.test(s.slice(s.indexOf("AND ${VIVA_AL_RASTREAR}")));
});

// 27 NOV 2026: cada página del mapa leía las 199.000 ofertas de España para
// quedarse con 25.000, y con la base cargada se cortaba (156 veces en un día).
test("el mapa de ofertas sale de una lista guardada y calculada por detrás, no de una consulta por página", async () => {
  const g = globalThis.__selloMapa = { consultas: [], activas: 0, maxActivas: 0, espera: 0, responder: () => [], memoria: new Map() };
  try {
    const m = await compilarRendimiento("mapa", 'export { GET } from "./app/sitemap-ofertas.xml/route";\n', "__selloMapa");
    g.responder = (sql) => (sql.includes("extract(epoch")
      ? Array.from({ length: 30000 }, (_, i) => ({ id: `o${i}`, f: String(1764000000000 - i * 1000) })) : []);
    const pedir = async (q) => { const r = await m.GET(new Request(`https://buscaycurra.es/sitemap-ofertas.xml${q}`)); return { status: r.status, texto: await r.text() }; };
    const antes = await pedir("?page=0");
    for (let i = 0; i < 100 && !g.memoria.has("sitemap-ofertas:es:v1"); i++) await new Promise((r) => setTimeout(r, 10));
    const p0 = await pedir("?page=0"), p1 = await pedir("?page=1"), indice = await pedir("");
    const urls = (t) => (t.match(/<url>/g) || []).length;
    const checks = {
      "sin lista todavía, 503 al momento": antes.status === 503,
      "la página 0, las 25.000 más nuevas": p0.status === 200 && urls(p0.texto) === 25000 && p0.texto.includes("/empleo/oferta/o0<"),
      "la página 1, el resto": urls(p1.texto) === 5000 && p1.texto.includes("/empleo/oferta/o25000<"),
      "el índice sale de la lista: 2 páginas": (indice.texto.match(/<sitemap>/g) || []).length === 2,
      "la base se lee una sola vez para todo": g.consultas.filter((c) => c.sql.includes("extract(epoch")).length === 1,
      "con 3 minutos de margen": g.consultas.some((c) => c.sql === "SET LOCAL statement_timeout = 180000"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar o falló: ${e.message?.slice(0, 160)}`);
    return false;
  } finally {
    g.memoria = null;
  }
});

// 27 NOV 2026, auditoría de textos: las plazas decían que solo publican datos
// las comunidades que hoy tienen plazas (el pie nombra cinco), y la carta sin
// oferta juntaba el cierre en una frase ("…cuando surja un hueco y podéis
// responder a este correo cuando queráis").
test("plazas: no dice que solo publiquen las que hoy tienen plazas; la carta cierra en dos frases", () => {
  const plazas = leerFuente("components/cursos/PlazasCurso.tsx");
  const carta = leerFuente("lib/cv-sender/cv-personalizer.ts");
  return plazas.includes("Ahora hay plazas por empezar en {cobertura")
    && !/\}: son las comunidades\s+que publican sus cursos/.test(plazas)
    && carta.includes("Un cierre sencillo en DOS frases cortas y separadas")
    && carta.includes('No las juntes en una sola con "y".')
    // Probado en producción: salía "por si necesitáis a alguien de camarero".
    && carta.includes("necesitáis a alguien${quien.puesto ? ` que trabaje de ${quien.puesto.toLowerCase()}` : \"\"}");
});

// 27 NOV 2026: "ORDER BY createdAt LIMIT 20" recorría las ofertas de la más
// nueva a la más vieja buscando 20 que casaran (EE. UU. + developer: >40 s).
test("trabajar-en/país/oficio filtra antes de ordenar y se guarda en Redis", () => {
  const p = leerFuente("app/trabajar-en/[pais]/[keyword]/page.tsx");
  return /WITH casan AS MATERIALIZED \([\s\S]*?"title" ILIKE \$2\s*\$\{soloRecientes \? [^}]*'3 days'[^}]*\}\s*\)\s*SELECT \* FROM casan ORDER BY "createdAt" DESC LIMIT 20/.test(p)
    // 29 dic: las palabras corrientes, con las de tres días basta; y si falla todo, se rehace por detrás sin pisar lo bueno
    && p.includes("if (recientes.length >= 20) return recientes;") && p.includes("if (recientes.length) return recientes; throw e;") && p.includes("siFalla: []")
    && leerFuente("lib/consulta-guardada.ts").includes("if (siFalla === undefined || guardado) return null;")
    && p.includes("consultaGuardada(`trabajar-en:v1:${codigo}:") && !p.includes("getPool()");
});

// "Veo en tu CV que has trabajado de camarera…": el curso que le falta para lo
// que ha trabajado, con la misma regla estricta que el correo de ofertas.
test("cursos según el CV: el que falta para lo trabajado, nunca el que ya tiene, sin abusar", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-sugerencia-entrada.ts", salida = ".sello-sugerencia.cjs";
  try {
    writeFileSync(entrada, 'export { cursosQueEncajan, textoSugerencia } from "./lib/cursos/sugerencia-cv";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const slugs = (cv) => m.cursosQueEncajan(cv).map((c) => c.slug).join(",");
    const casos = [
      [slugs({ experiencia: [{ puesto: "Camarera", empresa: "Bar Pepe" }] }), "manipulador-alimentos"],
      [slugs({ experiencia: [{ puesto: "Camarera" }], formacion: [{ titulo: "Manipulador de alimentos" }] }), ""],
      [slugs({ experiencia: [{ puesto: "Conductor", empresa: "Taxi" }] }), ""],
      [slugs({ experiencia: [{ puesto: "Mozo de almacén" }] }), "carretillero"],
      [slugs(null), ""],
      [slugs({ experiencia: "texto suelto" }), ""],
    ];
    const malos = casos.filter(([r, e]) => r !== e);
    if (malos.length) console.log(`     ↳ ${JSON.stringify(malos)}`);
    // Primera prueba en producción (12 oct): a un oficial soldador se le sugería
    // el curso de soldadura. Quien trabaja de algo acreditable recibe la vía de
    // la experiencia; y si el certificado ya está en su formación, nada.
    const soldador = m.cursosQueEncajan({ experiencia: [{ puesto: "Oficial soldador", empresa: "Metálicas SA" }] })[0];
    const conTitulo = m.cursosQueEncajan({ experiencia: [{ puesto: "Oficial soldador" }], formacion: [{ titulo: "Certificado de soldadura MIG/MAG" }] });
    const viaOk = soldador?.viaExperiencia === true && m.textoSugerencia(soldador, null, null).mensaje.includes("sin volver a clase")
      && conTitulo.length === 0;
    if (!viaOk) console.log("     ↳ al que ya trabaja de algo acreditable no se le ofrece la vía de la experiencia");
    const c = m.cursosQueEncajan({ experiencia: [{ puesto: "Camarera", empresa: "Bar Pepe" }] })[0];
    const t = m.textoSugerencia(c, { titulo: "Manipulador", municipio: "Tudela", provincia: "Navarra", inicio: "2026-11-03", horas: 10, modalidad: "presencial" }, { total: 23, zona: "Navarra" });
    const textoOk = t.mensaje.startsWith("Veo en tu CV que has trabajado de camarera en Bar Pepe.") && t.mensaje.includes("3 de noviembre") && t.mensaje.includes("23 ofertas");
    if (!textoOk) console.log(`     ↳ ${t.mensaje}`);
    // La plaza y el recuento viven en una librería que también usa Guzzi.
    const ruta = leerFuente("app/api/cursos/sugerencias-cv/route.ts") + leerFuente("lib/cursos/para-esa-persona.ts");
    // Plazas del Consorci (en catalán, para ocupados) se ofrecían "online" a
    // gente de Navarra o Asturias, y alguna empezaba al día siguiente.
    const plazaBien = ruta.includes('if (p.dirigido === "ocupados") return false;')
      && ruta.includes("if (p.inicio < enTresDias) return false;")
      && ruta.includes('if (p.modalidad === "online") return (PROVINCIAS_DE_FUENTE[p.fuente] ?? []).includes(provincia);');
    if (!plazaBien) console.log("     ↳ se pueden sugerir plazas de otra comunidad, solo para ocupados o que empiezan ya");
    const freno = /DIAS_ENTRE_SUGERENCIAS = 14;/.test(ruta) && /MAX_POR_PASADA = \d+;/.test(ruta)
      && ruta.includes("quedaSitioParaLoQuePuedeEsperar()") && ruta.includes("enlaceBajaSugerencias(cv.user_id)")
      && ruta.includes("sinSugerencias(") && ruta.includes('get("simular") === "1"') && ruta.includes("secretIguales(");
    if (!freno) console.log("     ↳ faltan los frenos de la ruta (14 días, tope, presupuesto, baja o secreto)");
    const cron = /^40 \*\/3 \* \* \* .*sugerencias-cursos-cv\.sh/m.test(leerFuente("scripts/vps/crontab.txt"))
      && leerFuente("scripts/vps/sugerencias-cursos-cv.sh").includes("/api/cursos/sugerencias-cv");
    if (!cron) console.log("     ↳ no está en el crontab cada 3 horas");
    const interruptor = leerFuente("components/MisAvisosCursos.tsx").includes("Sugerirme cursos según mi CV");
    return malos.length === 0 && viaOk && plazaBien && textoOk && freno && cron && interruptor;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// 14 oct 2026: la plantilla de Au Pair / Live-in Nanny no se podía ver a
// pantalla completa, "Ver carta" no enseñaba nada, "Descargar PDF" no hacía
// nada sin "Ver carta" antes (y no mandaba la sesión), y la plantilla decía
// "Au Pair" aunque fuera Live-in Nanny.
test("au pair: plantilla y carta a pantalla completa, PDF que descarga y rol correcto", () => {
  const p = leerFuente("app/app/au-pair/page.tsx");
  const t = leerFuente("components/AuPairPlantilla.tsx");
  const ok = {
    "botón de pantalla completa": p.includes('onClick={() => setVistaCompleta("plantilla")}') && p.includes("{vistaCompleta && ("),
    "ver carta la enseña": /function verCarta\(\) \{[\s\S]{0,200}setVistaCompleta\("carta"\)/.test(p) && p.includes("srcDoc={previewHTML}"),
    "descargar monta la carta y usa el camino del editor": /async function descargarCarta\(\) \{[\s\S]{0,300}const html = construirCarta\(\);[\s\S]{0,500}descargarCVComoPDF\(html/.test(p),
    "la plantilla recibe el rol": (p.match(/modo=\{modo\}/g) || []).length >= 2 && t.includes('modo === "live_in_nanny" ? "Live-in Nanny" : "Au Pair"') && !t.includes(">Au Pair Profile ·"),
  };
  const malos = Object.entries(ok).filter(([, v]) => !v).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// 14 oct 2026: "¿Cuántas ofertas contamos en Suiza?" buscaba el puesto
// "contamos" y Guzzi acababa tirando del CV. Una pregunta de cuántas hay en un
// país no lleva puesto: tiene que acabar en el recuento del país.
test("Guzzi: «¿cuántas ofertas tenemos en Suiza?» no se convierte en un puesto", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-cuantas-entrada.ts", salida = ".sello-cuantas.cjs";
  try {
    writeFileSync(entrada, 'export { extractJobTerm } from "./lib/guzzi/intents";\nexport { limpiarTerminoBusqueda, detectarPais } from "./lib/guzzi/paises-detect";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const puesto = (f) => m.limpiarTerminoBusqueda(m.extractJobTerm(f));
    const casos = [
      ["¿Cuántas ofertas contamos en Suiza?", null],
      ["cuantas ofertas contabamos en suiza", null],
      ["cuántas ofertas tenemos en Suiza", null],
      ["¿cuántos trabajos tenéis en Noruega?", null],
      ["busco trabajo de camarero en Suiza", "camarero"],
      ["gestor de cuentas en Madrid", "gestor de cuentas"],
    ];
    const malos = casos.filter(([f, e]) => puesto(f) !== e).map(([f]) => `${f} → ${JSON.stringify(puesto(f))}`);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    // Y el recuento no puede caer por tiempo: Alemania pasaba de 15 s, daba 0
    // y Guzzi preguntaba por el puesto en vez de contestar.
    const ruta = leerFuente("app/api/gusi/chat/route.ts");
    // 27 nov 2026: Guzzi usa la cuenta común (lib/job-search/ofertas-por-pais.ts), y lo
    // guardado y con margen está en lib/consulta-guardada.ts, con candado.
    const guardada = leerFuente("lib/consulta-guardada.ts");
    const comun = leerFuente("lib/job-search/ofertas-por-pais.ts");
    const recuento = ruta.includes("await ofertasPorPaisComun()") && comun.includes("consultaGuardada(CLAVE,") && comun.includes("300000")
      && guardada.includes("SET LOCAL statement_timeout") && guardada.includes("if (turno > 1 || (turno === 0 && !esperar)) return null;")
      && ruta.includes("consultaGuardada(`guzzi:ciudades-top:");
    if (!recuento) console.log("     ↳ el recuento por país no está guardado ni tiene margen de tiempo");
    return malos.length === 0 && recuento && m.detectarPais("¿Cuántas ofertas contamos en Suiza?")?.codigo === "ch";
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// RENOVACIONES (18 oct 2026): quien ya tiene el carné quiere saber cada cuánto
// caduca y qué hacer. Solo con el plazo confirmado en una fuente, y la TIP del
// vigilante decía "no caduca" cuando vale 10 años (Orden INT/318/2011, art. 14.2).
test("renovación de carnés: plazos con fuente, en la ficha y con página propia", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-renovar-entrada.ts", salida = ".sello-renovar.cjs";
  try {
    writeFileSync(entrada, 'export { tiposConRenovacion, tipoPorSlug } from "./lib/cursos/tipos";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const conRenovacion = m.tiposConRenovacion("ES").map(t => t.slug);
    const vigilante = m.tipoPorSlug("vigilante-seguridad");
    const ficha = leerFuente("components/cursos/DetalleCurso.tsx");
    const pagina = leerFuente("app/cursos/[tipo]/renovar/page.tsx");
    const mapa = leerFuente("app/sitemap.ts");
    const checks = {
      "los seis carnés confirmados tienen renovación": ["carretillero", "plataforma-elevadora", "tpc-construccion", "cap-conductor-profesional", "vigilante-seguridad", "soldadura"].every(s => conRenovacion.includes(s)),
      "sin plazo confirmado no se inventa": !conRenovacion.includes("gases-fluorados") && !conRenovacion.includes("manipulador-alimentos"),
      "cada renovación lleva casillas y fuente": m.tiposConRenovacion("ES").every(t => t.renovacion.cada && t.renovacion.casillas.length > 0
        && t.renovacion.fuentes.length > 0 && t.renovacion.fuentes.every(f => f.url.startsWith("https://"))),
      "la TIP caduca a los 10 años": vigilante?.validezAnios === 10 && !/no caduca/i.test(JSON.stringify(vigilante)),
      "la TPC caduca a los 5 años": m.tipoPorSlug("tpc-construccion")?.validezAnios === 5,
      "la ficha lleva al bloque de renovación": ficha.includes('href="#renovacion"') && ficha.includes('id="renovacion"') && ficha.includes("<CasillasRenovacion r={t.renovacion} />"),
      "página pública por carné, 404 si no hay dato": pagina.includes('tiposConRenovacion("ES").map(t => ({ tipo: t.slug }))') && pagina.includes("if (!t?.renovacion) notFound();"),
      "índice público y en la app": leerFuente("app/cursos/renovar/page.tsx").includes('<ListaRenovaciones base="/cursos" />')
        && leerFuente("app/app/formacion/renovar/page.tsx").includes('<ListaRenovaciones base="/app/formacion" />'),
      "el listado de cursos enlaza a renovaciones": leerFuente("components/cursos/ListaCursos.tsx").includes("href={`${base}/renovar`}"),
      "en el sitemap": mapa.includes("...paginasRenovar,") && mapa.includes("/cursos/renovar`"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// RENOVACIONES, FASE 2 (18 oct 2026): "ya lo tengo", cuándo caduca y el aviso
// 3 meses y 1 mes antes. Un CAP o una TPC caducados te dejan sin trabajar.
test("mis carnés: fecha de caducidad bien calculada, avisos con baja y Guzzi con la ficha verificada", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-carnes-entrada.ts", salida = ".sello-carnes.cjs";
  try {
    writeFileSync(entrada, 'export { calcularCaducidad, fechaValida, enHorarioDeAviso } from "./lib/cursos/carnes";\nexport { preguntaPorRenovacion, carneEnTexto } from "./lib/guzzi/renovacion";\nexport { tipoPorSlug } from "./lib/cursos/tipos";\nexport { carnesEnElCv } from "./lib/cursos/carnes-en-cv";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const enCv = (cv) => JSON.stringify(m.carnesEnElCv(cv));
    const avisos = leerFuente("app/api/cursos/carnes/avisos/route.ts");
    const checks = {
      "carretillero sacado el 15-3-2020 caduca el 15-3-2025": m.calcularCaducidad(m.tipoPorSlug("carretillero"), "2020-03-15") === "2025-03-15",
      "la TIP, a los 10 años": m.calcularCaducidad(m.tipoPorSlug("vigilante-seguridad"), "2018-06-01") === "2028-06-01",
      "el soldador pone su fecha (depende de su certificado)": m.calcularCaducidad(m.tipoPorSlug("soldadura"), "2024-01-10") === null,
      "fechas imposibles fuera": m.fechaValida("2026-02-30") === null && m.fechaValida("2026-02-28") === "2026-02-28",
      "Guzzi reconoce «¿Cómo renuevo el CAP?»": m.preguntaPorRenovacion("¿Cómo renuevo el CAP?") && m.carneEnTexto("¿Cómo renuevo el CAP?") === "cap-conductor-profesional",
      "«convencer» no es «vence»": !m.preguntaPorRenovacion("como convencer al encargado de carretillero"),
      "el carné de conducir no es el CAP": m.carneEnTexto("renovar el carnet de conducir") === null,
      "Guzzi lo contesta con la ficha": leerFuente("app/api/gusi/chat/route.ts").includes("respuestaRenovacion(message, userId)"),
      "la ficha tiene «Ya lo tengo»": leerFuente("components/cursos/DetalleCurso.tsx").includes("<MiCarne slug={t.slug}"),
      "avisos: solo uuid, correo solo si se aprueba, se puede simular": avisos.includes("UUID.test(r.user_id)") && avisos.includes('process.env.CARNES_AVISO_CORREO === "1"') && avisos.includes('params.get("simular") === "1"'),
      "el correo lleva baja firmada": avisos.includes("bajaUrl: enlaceBajaCarnes(r.user_id)") && leerFuente("lib/cursos/carnes.ts").includes("timingSafeEqual"),
      // Solo si el CV nombra el carné: ser conductor no es tener el CAP.
      "el CV propone los carnés que nombra, y solo esos": enCv({ formacion: "Carnet de carretillero (UNE 58451)" }) === '["carretillero"]'
        && enCv({ titulo: "Conductor de reparto", descripcion: "Furgoneta, carnet B" }) === "[]"
        && enCv({ certificaciones: "CAP en vigor, carnet C+E" }) === '["cap-conductor-profesional"]'
        && enCv({ descripcion: "Capacidad de trabajo en equipo" }) === "[]",
      "se borran al borrar la cuenta": leerFuente("lib/cuenta/borrar-datos.ts").includes('carne_usuario: "user_id"'),
      // Michel: "programarlo para horarios óptimos". Entre semana a media mañana de
      // España, también después del cambio de hora (el servidor va en UTC).
      "a las 10:30 de España entre semana, en verano y en invierno": m.enHorarioDeAviso(new Date("2026-10-19T08:30:00Z"))
        && m.enHorarioDeAviso(new Date("2026-10-26T09:30:00Z")) && !m.enHorarioDeAviso(new Date("2026-10-26T08:30:00Z"))
        && !m.enHorarioDeAviso(new Date("2026-10-24T08:30:00Z")) && avisos.includes("!enHorarioDeAviso()"),
      "programado de lunes a viernes": leerFuente("scripts/vps/crontab.txt").includes("30 8,9 * * 1-5 /usr/bin/flock -n /tmp/avisos-carnes.lock"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// LA VOZ DEL ENTREVISTADOR (18 oct 2026). Michel: "una voz relajada, agradable,
// que no sea tan autoritaria". Antes leía la voz que trajera cada móvil (en la
// app de Android, ninguna), cada respuesta llevaba "A mejorar" y una nota del 1
// al 10, y las preguntas no salían del CV.
test("entrevista: voz grabada para cada pregunta, tono que anima y preguntas según el CV", async () => {
  const { execFileSync } = await import("node:child_process");
  const { existsSync, unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-entrevista-entrada.ts", salida = ".sello-entrevista.cjs";
  try {
    writeFileSync(entrada, 'export { textosGrabados, sectorDePuestos, PREGUNTAS } from "./lib/entrevistas/preguntas";\nexport { partesDelFeedback } from "./lib/entrevistas/feedback";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const grabado = JSON.parse(leerFuente("lib/entrevistas/voz-grabada.json") || "{}");
    const textos = m.textosGrabados();
    const sinAudio = textos.filter(t => !existsSync(`public/voz/entrevista/${t.id}.mp3`)).map(t => t.id);
    // Si alguien cambia una pregunta sin volver a grabarla, se oiría otra cosa.
    const desfasados = textos.filter(t => grabado[t.id] !== t.texto).map(t => t.id);
    const sector = (p) => m.sectorDePuestos([p]);
    const casos = [
      ["Camarera de pisos", "limpieza"], ["Camarero", "hosteleria"], ["Auxiliar de ayuda a domicilio", "cuidados"],
      ["Auxiliar de enfermería", "salud"], ["Mozo de almacén", "almacen"], ["Conductor de camión", "transporte"],
      ["Peón de obra", "construccion"], ["Operario de limpieza", "limpieza"], ["Dependienta", "comercio"],
    ];
    const malSector = casos.filter(([p, s]) => sector(p) !== s).map(([p]) => `${p} → ${sector(p)}`);
    const partes = m.partesDelFeedback("**BIEN:** Has dado un ejemplo.\nPULIR: Di cuánto tiempo.\nDILO ASI: «Llevé seis mesas a la vez.»");
    const ruta = leerFuente("app/api/entrevistas/feedback/route.ts");
    const pagina = leerFuente("app/app/entrevistas/page.tsx");
    const grabadora = leerFuente("components/VoiceInterview/VoiceRecorder.tsx");
    const checks = {
      [`cada frase tiene su audio (faltan: ${sinAudio.slice(0, 4).join(", ")})`]: sinAudio.length === 0,
      [`lo grabado es lo que se lee (desfasados: ${desfasados.slice(0, 4).join(", ")})`]: desfasados.length === 0,
      "cinco sectores nuevos": ["almacen", "limpieza", "construccion", "transporte", "cuidados"].every(s => m.PREGUNTAS[s]?.length >= 5),
      [`el sector sale del puesto (${malSector.join(" · ")})`]: malSector.length === 0,
      "las tres casillas se separan": partes?.bien === "Has dado un ejemplo." && partes?.diloAsi === "Llevé seis mesas a la vez.",
      "sin nota del 1 al 10 en cada respuesta": !ruta.includes("Puntuación") && ruta.includes("Sin notas ni puntuaciones") && ruta.includes("partesDelFeedback(feedback)"),
      "la pantalla usa la voz grabada, no la del móvil": pagina.includes("hablar(clips") && !pagina.includes("new SpeechSynthesisUtterance") && pagina.includes('fetch("/api/entrevistas/sector"'),
      "el micrófono se cierra al contestar y calla al entrevistador": grabadora.includes("if (disabled && escuchando) pararEscucha();") && pagina.includes("alEscuchar={() => parar()}"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// AUDITORÍA PARA LAS ONG (19 oct 2026): los cuatro fuertes (CV, envíos,
// migración y cursos) tienen que entenderse sin ayuda y no decir nada falso.
test("los cuatro fuertes, claros y sin afirmaciones falsas (auditoría para las ONG)", async () => {
  const { execFileSync } = await import("node:child_process");
  const { existsSync, unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-ong-entrada.ts", salida = ".sello-ong.cjs";
  try {
    writeFileSync(entrada, 'export { leerIdiomas, escribirIdiomas } from "./components/cv/SelectorIdiomas";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", "--jsx=automatic", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const ida = (t) => m.escribirIdiomas(m.leerIdiomas(t));
    const cv = leerFuente("app/app/curriculum/Content.tsx");
    const envios = leerFuente("app/app/envios/page.tsx");
    const aupair = leerFuente("app/app/au-pair/page.tsx");
    const todo = ["app/app/buscar/page.tsx", "app/app/gusi/page.tsx"].map(leerFuente).join("\n");
    const checks = {
      "sin «uno entre 2.000» (no tenía fuente) ni «Contrato directo»": !/[">]\s*(CV propio, no )?[Uu]no entre 2\.000/.test(todo) && !todo.includes("Contrato directo"),
      "el CV enseña qué es cada campo": !cv.includes('className="sr-only" htmlFor="cv-') && !cv.includes('className="sr-only" htmlFor={`cv-'),
      "idiomas con nivel en palabras, sin romper los CV hechos": cv.includes("<SelectorIdiomas") && !cv.includes("Formato: Idioma:nivel (0-100)")
        && ida("Español:95, Inglés:60") === "Español:95, Inglés:60" && ida("Inglés B1, Francés:40") === "Inglés B1, Francés:40",
      // Se decide al abrir el CV (20 nov 2026): decidirlo en cada letra hacía saltar la pantalla al cruzar el 50 %.
      "con el CV casi vacío, subir el PDF va lo primero": cv.includes("{subirArriba && bloqueSubirPDF}") && cv.includes("subirArribaRef.current = pct < 50") && !cv.includes("Completitud del CV"),
      "envíos: «Entregado» y «No llegó» con nombre y filtro": envios.includes('entregado: "Entregado"') && envios.includes('rebotado: "No llegó"')
        && envios.includes('estados: ["enviado", "entregado"]') && !envios.includes(">\n              Limpiar todo"),
      "contador de envíos en palabras": leerFuente("components/UsageCounter.tsx").includes("{enviosQuedan} quedan"),
      "au pair: sin «¡vuelve mañana!» con envíos por delante, país y no gentilicio, una sola casilla de fumador":
        !aupair.includes("disponible{auPairStats.disponibles !== 1 ? \"s\" : \"\"} hoy — ¡vuelve mañana!")
        && aupair.includes("nombrePaisEs(n.code)") && !aupair.includes("Fumador/a</span>"),
      "ofertas de cuidado de niños con su nombre y el salario en español": leerFuente("components/AuPairOfertasRecientes.tsx").includes('titulo: "Ofertas para cuidar niños"')
        && leerFuente("components/AuPairOfertasRecientes.tsx").includes("salarioLegible(o.salary)"),
      "pestañas de país con nombre también en el móvil": !leerFuente("app/app/emigrar/page.tsx").includes('<span className="hidden sm:inline">{t.label}</span>'),
      "plazas de tu provincia y el centro sin código interno": leerFuente("components/cursos/PlazasCurso.tsx").includes("if (!provinciaLista) return;")
        && leerFuente("components/cursos/PlazasCurso.tsx").includes("centroLegible(p.centro)"),
      "banderas también en Windows, con su autoría": leerFuente("app/layout.tsx").includes("<PolyfillBanderas />") && existsSync("public/fonts/banderas.woff2")
        && leerFuente("app/aviso-legal/page.tsx").includes("Twemoji"),
      "el aviso de cookies no tapa los botones": leerFuente("components/CookieBanner.tsx").includes("document.body.style.paddingBottom"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// 19 oct 2026, Michel: dos entrevistas a la semana en el plan gratis ("si no
// nos cuesta créditos": la voz está grabada y el entrevistador va por el nivel
// gratuito), y "dejemos de atacar" a InfoJobs: se compara solo si lo preguntan.
test("plan gratis con 2 entrevistas a la semana, y sin atacar a la competencia", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-cupo-entrada.ts", salida = ".sello-cupo.cjs";
  try {
    writeFileSync(entrada, 'export { semanaIso, RESPUESTAS_POR_SESION } from "./lib/entrevistas/cupo";\nexport { LIMITS } from "./lib/plan-limits";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const ruta = leerFuente("app/api/entrevistas/feedback/route.ts");
    const pantalla = leerFuente("app/app/entrevistas/page.tsx");
    const ataques = [
      ["app/app/gusi/page.tsx", "InfoJobs"], ["app/app/page.tsx", "InfoJobs / LinkedIn"], ["app/auth/login/page.tsx", "<span className=\"text-center\">InfoJobs / LinkedIn</span>"],
      ["app/app/bienvenida/BienvenidaClient.tsx", "alternativa real a InfoJobs"], ["app/empresas/page.tsx", "Sin depender de InfoJobs"], ["app/(home)/page.tsx", "ni se llegan a leer"],
    ].filter(([f, t]) => leerFuente(f).includes(t)).map(([f]) => f);
    const checks = {
      "gratis: 2 entrevistas a la semana; de pago: sin límite": m.LIMITS.free.entrevistasSemana === 2
        && ["esencial", "pro", "empresa"].every((p) => m.LIMITS[p].entrevistasSemana === null),
      "la semana empieza el lunes": m.semanaIso(new Date("2026-10-19T08:00:00Z")) === "2026-W43" && m.semanaIso(new Date("2026-10-25T20:00:00Z")) === "2026-W43"
        && m.semanaIso(new Date("2026-10-26T08:00:00Z")) === "2026-W44",
      "una entrevista no da para infinitas respuestas": m.RESPUESTAS_POR_SESION > 0 && m.RESPUESTAS_POR_SESION <= 15,
      "la respuesta gasta el cupo en vez de cerrar el simulador al plan gratis": ruta.includes("usarEntrevista(user.id, plan, sesion)") && !ruta.includes("está en los planes de pago"),
      "la pantalla abre una entrevista al empezar y enseña lo que queda": pantalla.includes("sesion: sesionActual") && pantalla.includes("Plan gratis: te ") && pantalla.includes("disabled={sinCupo}"),
      "precios dicen lo mismo": leerFuente("app/precios/page.tsx").includes("ensayos de entrevista con voz a la semana"),
      [`sin ataques a InfoJobs (${ataques.join(", ")})`]: ataques.length === 0,
      "Guzzi compara solo si se lo preguntan y sin hablar mal": leerFuente("lib/guzzi/prompts.ts").includes("No hables mal de InfoJobs"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// Recorrido con una cuenta gratis nueva (19 oct 2026): la primera pantalla se
// veía vacía (la ruedita usaba "border-3", que Tailwind no tiene: borde 0) y el
// plan gratis no veía cuántos envíos le quedaban.
test("una cuenta gratis nueva ve que carga y cuántos envíos le quedan", () => {
  const ruedas = ["app/app/bienvenida/BienvenidaClient.tsx", "app/app/curriculum/Content.tsx", "app/app/perfil/page.tsx"]
    .filter((f) => /\bborder-3\b/.test(leerFuente(f)));
  const contador = leerFuente("components/UsageCounter.tsx");
  const checks = {
    [`ruedas de carga visibles (${ruedas.join(", ")})`]: ruedas.length === 0,
    "la bienvenida dice que está cargando": leerFuente("app/app/bienvenida/BienvenidaClient.tsx").includes("Preparando tu panel…"),
    "el contador sale también en el plan gratis, con lo que de verdad queda": !contador.includes('usage.plan === "free") return null')
      && contador.includes("Math.min(usage.envios.remainingDia"),
    "lista de envíos vacía dice que aún no hay": leerFuente("app/app/envios/page.tsx").includes("Todavía no has enviado ningún CV."),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// CONFIRMAR EL CORREO (20 oct 2026). 56 de 206 cuentas sin confirmar. Tras
// registrarse salía "¡Cuenta creada!" con un check y el botón grande era "Ir al
// login"; había correos con erratas (gmaill.com, gail.com) y nadie recordaba
// nada a quien no confirmaba. Michel: que se mande solo a quien le falta.
test("confirmar el correo: lo que falta en grande, erratas avisadas y un recordatorio que no caduca", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-confirmar-entrada.ts", salida = ".sello-confirmar.cjs";
  try {
    writeFileSync(entrada, 'export { sugerenciaCorreo } from "./lib/auth/sugerencia-correo";\nexport { enlaceConfirmar, firmaConfirmarValida } from "./lib/auth/confirmar-correo";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    // La firma lee el secreto del entorno: se pone y se quita sin esperar a nada,
    // así ninguna otra prueba lo ve.
    const antes = process.env.ALERTS_SECRET;
    process.env.ALERTS_SECRET = "secreto-del-sello";
    const id = "0b5e6c1a-2f4d-4c8e-9a7b-3d2e1f0a9b8c", otro = "1c6f7d2b-3a5e-4d9f-8b8c-4e3f2a1b0c9d";
    const t = new URL(m.enlaceConfirmar(id)).searchParams.get("t");
    const firmas = m.firmaConfirmarValida(id, t) && !m.firmaConfirmarValida(otro, t) && !m.firmaConfirmarValida(id, t.slice(0, -1) + "x");
    if (antes === undefined) delete process.env.ALERTS_SECRET; else process.env.ALERTS_SECRET = antes;

    const recordar = leerFuente("app/api/auth/recordar-confirmacion/route.ts");
    const confirmar = leerFuente("app/api/auth/confirmar/route.ts");
    const smtp = leerFuente("lib/email/smtp-sender.ts");
    const correo = smtp.slice(smtp.indexOf("export async function sendConfirmarCorreoEmail"), smtp.indexOf("// ─── Bienvenida que llegó tarde"));
    const registro = leerFuente("app/auth/registro/page.tsx");
    const checks = {
      "«¿Querías decir…?» con las erratas vistas": m.sugerenciaCorreo("ana@gmaill.com") === "ana@gmail.com" && m.sugerenciaCorreo("ana@gail.com") === "ana@gmail.com"
        && m.sugerenciaCorreo("ana@gmail.es") === "ana@gmail.com" && m.sugerenciaCorreo("ana@hotmial.com") === "ana@hotmail.com",
      "y nada con los que existen": m.sugerenciaCorreo("ana@hotmail.es") === null && m.sugerenciaCorreo("ana@mail.com") === null
        && m.sugerenciaCorreo("ana@live.fr") === null && m.sugerenciaCorreo("ana@gmail.com") === null,
      "el enlace del correo va firmado y solo vale para esa cuenta": firmas,
      "tras registrarse, lo que falta en grande y sin «Ir al login»": registro.includes("Confirma tu correo") && !/>\s*¡Cuenta creada!/.test(registro)
        && !registro.includes("Ir al login") && registro.includes("Corrígelo") && registro.includes("sugerenciaCorreo(email)"),
      // 7 nov 2026: "sin confirmar" es sin el correo verificado (lib/auth/correo-verificado.ts).
      "el botón solo sirve sin confirmar, con enlace recién hecho": confirmar.includes("if (correoVerificado(cuenta)) return (await sesionDe(req, userId)) ? aLaApp : alLogin;")
        && confirmar.includes('generateLink({ type: "magiclink"')
        // 22 oct 2026: se canjea en el servidor (en el navegador, el reintento de
        // Supabase gastaba el enlace y salía "Algo no fue bien" con la cuenta dentro).
        && confirmar.includes("publico.auth.verifyOtp(") && confirmar.includes("/auth/callback#") && !confirmar.includes("/auth/callback?token_hash=")
        && leerFuente("app/auth/callback/page.tsx").includes("if (error && !(await supabase.auth.getSession()).data.session)"),
      "recordatorio: sin confirmar, de 1 a 30 días, una vez y solo si salió": recordar.includes("!correoVerificado(u) && !confirmoConEnlace(u)") && recordar.includes("dias >= 1 && dias <= 30")
        && recordar.includes("!u.app_metadata?.recordatorio_confirmar_en")
        && recordar.indexOf("if (!salio) continue;") > 0 && recordar.indexOf("if (!salio) continue;") < recordar.indexOf("recordatorio_confirmar_en: new Date"),
      "a media mañana entre semana y nunca a cuentas de prueba": recordar.includes("!enHorarioDeAviso()") && recordar.includes("resend\\.dev")
        && leerFuente("scripts/vps/crontab.txt").includes("45 8,9 * * 1-5 /usr/bin/flock -n /tmp/recordar-confirmacion.lock"),
      // Las ofertas piden entrar, y sin confirmar no se puede: el único enlace es el botón.
      "el correo no se come el cupo y su único enlace es el botón": correo.includes("puedeEsperar: true") && !correo.includes("x.url") && correo.includes("params.enlace"),
      "el del primer día ya no va a quien no puede hacer ningún paso": leerFuente("app/api/onboarding/recordatorios/route.ts").includes("!correoVerificado(u)) continue;"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// VIENE DE EMIGRAR (21 oct 2026). "Ver todas las ofertas en Australia" ponía
// Tudela (la ciudad del perfil) en el "¿Dónde?" con la bandera de Australia
// debajo; "Japón" en el "¿Dónde?" daba camareros de Sevilla (se buscaba como
// ciudad y se caía a las APIs externas, que son de España); todo Estados Unidos
// tardaba 16 s y salían ofertas españolas. Y "Lo que he enviado" parpadeaba:
// cada 30 s la rueda tapaba la lista entera.
test("emigrar → ofertas: el país del que vienes, nunca España por detrás, y envíos sin parpadeo", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-pais-entrada.ts", salida = ".sello-pais.cjs";
  try {
    writeFileSync(entrada, 'export { paisPorNombre } from "./lib/paises";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const buscar = leerFuente("app/app/buscar/page.tsx");
    const api = leerFuente("app/api/jobs/search/route.ts");
    const envios = leerFuente("components/CVSenderDashboard.tsx");
    const checks = {
      "reconoce el país escrito como sea": m.paisPorNombre("Japón") === "JP" && m.paisPorNombre("japon") === "JP" && m.paisPorNombre("Inglaterra") === "UK"
        && m.paisPorNombre("EE.UU.") === "US" && m.paisPorNombre("Australia") === "AU",
      "y una ciudad no es un país": m.paisPorNombre("Tudela") === null && m.paisPorNombre("Paris") === null && m.paisPorNombre("") === null,
      "viniendo de otro país no se pone la ciudad del perfil": buscar.includes("if (paisDeFuera) return;") && buscar.includes("useState(ubicacionInicial)"),
      "y se busca solo con los valores en la llamada, no con el formulario": buscar.includes("buscar(undefined, { keyword: urlKeyword, ubicacion: ubicacionInicial })") && !buscar.includes("form.requestSubmit()"),
      "la bandera a mano arrastra el «¿Dónde?»": buscar.includes("onCambiarPais={elegirPaisAMano}"),
      "el Jooble español solo con España": buscar.includes('paisParaBuscar !== "ES" ? Promise.resolve([])'),
      "la API busca en todo el país escrito": api.includes("const paisEscrito = paisPorNombre(location);"),
      "fuera de España nunca las APIs españolas": (api.match(/if \(!externasValen\)/g) || []).length === 2,
      "todo un país grande, por fecha y con tope": api.includes('ORDER BY "createdAt" DESC') && api.includes("masDe: true"),
      "lo enviado se refresca sin tapar la lista": envios.includes("setInterval(() => void loadData(true), 30_000)") && envios.includes("if (!enSegundoPlano) { setLoading(true); setError(null); }"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// INVITAR A UN AMIGO (21 oct 2026). Solo el plan Pro tenía código y no había
// nadie de pago: 0 invitaciones en la historia. La página no decía qué se
// ganaba, y el "+10 CVs" que se apuntaba no lo miraba el límite de envíos.
// Lo aprobado por Michel: +5 envíos y +1 foto por amigo que confirma, el amigo
// empieza con +5, hasta 10 al mes, y los extras se gastan al acabarse el plan.
test("invitar a un amigo: invita cualquiera, se dice qué se gana y los extras se usan de verdad", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-referidos-entrada.ts", salida = ".sello-referidos.cjs";
  try {
    writeFileSync(entrada, 'export { ENVIOS_POR_AMIGO, FOTOS_POR_AMIGO, ENVIOS_DEL_INVITADO, AMIGOS_CON_PREMIO_AL_MES } from "./lib/referidos/premios";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--packages=external", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}`);
    const premios = leerFuente("lib/referidos/premios.ts");
    const limite = leerFuente("lib/cv-sender/rate-limiter.ts");
    const ruta = leerFuente("app/api/referidos/route.ts");
    const pagina = leerFuente("app/app/referidos/Content.tsx");
    const planes = leerFuente("lib/plan-limits.ts");
    const extra = limite.slice(limite.indexOf("async function conEnvioExtra"), limite.indexOf("// ─── Funciones Principales"));
    const checks = {
      "lo aprobado: 5 envíos y 1 foto por amigo, 5 para el amigo, 10 al mes": m.ENVIOS_POR_AMIGO === 5 && m.FOTOS_POR_AMIGO === 1 && m.ENVIOS_DEL_INVITADO === 5 && m.AMIGOS_CON_PREMIO_AL_MES === 10,
      "invita cualquiera, también el plan gratis": !planes.includes("codigosPromocionales: false") && !ruta.includes("status: 402"),
      "la página dice qué se gana, con las mismas cifras": pagina.includes("+5 envíos de CV y +1 foto con la cámara") && pagina.includes("Empieza con 5 envíos de CV extra") && !pagina.includes("del plan Pro"),
      "y quien llega invitado lo ve al registrarse": leerFuente("app/auth/registro/page.tsx").includes("Vienes invitado"),
      "bienvenida y canjear reparten igual": leerFuente("lib/onboarding/dar-bienvenida.ts").includes("aplicarReferido(supabaseAdmin, userId, ref)") && ruta.includes("aplicarReferido(supabaseAdmin, user.id, codigo)")
        && !leerFuente("lib/onboarding/dar-bienvenida.ts").includes("referral_credits"),
      "el código a mano, solo para cuentas nuevas": ruta.includes("30 * 86400000"),
      "los extras entran en los tres topes del plan": (limite.match(/return conEnvioExtra\(userId, companyEmail, \{/g) || []).length === 3,
      "uno por empresa y día, y nunca por un envío que luego se rechaza": extra.indexOf("canSendToCompany") > 0 && extra.indexOf("canSendToCompany") < extra.indexOf("gastarEnvioExtra(userId, companyEmail)")
        && premios.includes("FOR UPDATE") && premios.includes("envio:${companyEmail.trim().toLowerCase()}:${new Date().toISOString().slice(0, 10)}"),
      "el saldo nunca baja de cero": premios.includes("CHECK (envios_extra >= 0)") && premios.includes("fotos_extra > 0"),
      "la cámara usa las fotos ganadas": leerFuente("app/api/gusi/analyze-image/route.ts").includes("gastarFotoExtra(userId)"),
      "se borran al borrar la cuenta": leerFuente("lib/cuenta/borrar-datos.ts").includes('premios_usuario: "user_id"'),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo compilar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// LAS FOTOS DEL MÓVIL (21 oct 2026, antes de una presentación). La foto del CV
// no podía pasar de 3 MB y la de au pair de 5; una foto del móvil pesa 3-6 MB
// y salía "La imagen no puede superar 3 MB". Ahora se reducen antes de subir.
test("fotos del móvil: se reducen antes de subirlas al CV y a au pair", () => {
  const util = leerFuente("lib/imagen/foto-para-subir.ts");
  const cv = leerFuente("app/app/curriculum/Content.tsx");
  const au = leerFuente("app/app/au-pair/page.tsx");
  const reduceAntes = (src, tope) => src.indexOf("await fotoParaSubir(original)") > 0
    && src.indexOf("await fotoParaSubir(original)") < src.indexOf(tope);
  const checks = {
    "la utilidad deja la foto en JPEG de 1.200 px con fondo blanco": util.includes("ladoMax = 1200") && util.includes('lienzo.toBlob(ok, "image/jpeg", calidad)') && util.includes('ctx.fillStyle = "#ffffff"'),
    "el CV reduce antes de mirar los 3 MB": reduceAntes(cv, "if (file.size > 3 * 1024 * 1024)"),
    "au pair reduce antes de mirar los 5 MB": reduceAntes(au, "if (file.size > 5 * 1024 * 1024)"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// LA RESPUESTA A UNA FOTO, A LA VISTA (21 oct 2026, antes de enseñar la cámara
// en una charla): tras una foto la respuesta quedaba 4.500 px por debajo de lo que
// se veía. Desde el 18 dic 2026 la página tiene alto fijo y lo que se desplaza es
// solo la caja de mensajes: se baja la caja, y otra vez cuando carga la foto.
test("Guzzi baja al último mensaje también en el móvil, y otra vez al cargar una foto", () => {
  const c = leerFuente("components/GusiChat.tsx");
  return c.includes("if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;")
    && c.includes('caja.addEventListener("load", alCargar, true);')
    && leerFuente("app/app/gusi/page.tsx").includes('className="alto-chat flex pt-14"');
});

// LOS AVISOS, POR EL CV (22 oct 2026). Alumnos de una charla con CV de camarero
// o dependienta recibían "bastantes ofertas" de almacén: la alerta que crea la
// bienvenida no tiene palabra y mandaba todo lo nuevo de su ciudad. Y en la
// lectura del CV, "5 años de experiencia" era un puesto, "Full Stack" buscaba
// "full" y "Ayudante de cocina" recibía "Vendedor/a experto/a en cocinas".
test("avisos y recomendaciones salen del CV: sin palabra, por sus puestos; sin CV ni oficio, nada al azar", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = ".sello-puestos-cv2.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/job-search/puestos-del-cv.ts", "--bundle", "--format=cjs", "--platform=node",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}?${Date.now()}`);
    const dev = m.patronesDelCv({ subtitulo: "Desarrollador Full Stack · 5 años de experiencia", experiencia: [{ puesto: "Full Stack Developer", fechas: "2020 - 2022" }] });
    const farmacia = m.patronesDelCv({ subtitulo: "TÉCNICA DE FARMACIA", experiencia: [{ puesto: "ATENCIÓN AL PÚBLICO" }, { puesto: "PRODUCTOS NATURALES" }] });
    const cocina = { subtitulo: "Ayudante de cocina" };
    const alertas = leerFuente("app/api/push/send-alerts/route.ts");
    const checks = {
      "«5 años de experiencia» y «Full» no son un oficio": !dev.includes("anos") && !dev.includes("full") && dev.includes("stack") && dev.includes("desarrollad"),
      "«Atención al público» y «Productos» tampoco": farmacia.join() === "farmaci",
      "a quien es de cocina no le salen vendedores de cocinas": /cocinas/.test(m.exclusionesDelCv(cocina, m.patronesDelCv(cocina)) || "")
        && m.exclusionesDelCv({ subtitulo: "Montador de cocinas" }, ["montad", "cocin"]) === null,
      "la alerta sin palabra busca por los puestos del CV": alertas.includes("const puesto = a.keyword.trim() ? null : puestoDeLaAlerta(a.user_id);")
        && alertas.includes("keywordClause = `(title ~* $${bpIdx}"),
      "sin CV, por el oficio del registro": alertas.includes("if (!patrones.length && oficio) { cv = { subtitulo: oficio }; patrones = patronesDelCv(cv); }"),
      "sin CV ni oficio, nada al azar (tampoco del inventario)": alertas.includes('keywordClause = "FALSE";') && alertas.includes("const elegible = !sinNada &&"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
});

// LA PLANTILLA SENCILLA (22 oct 2026). A los alumnos de los cursos les piden
// dejar colores y adornos y mandar el CV de siempre: blanco y negro,
// "CURRÍCULUM VITAE" arriba, datos personales con etiqueta, foto al lado y
// apartados subrayados con viñetas. Va la primera, como recomendada.
test("plantilla Sencilla: la primera y recomendada, en blanco y negro y traducida", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync, writeFileSync } = await import("node:fs");
  const entrada = ".sello-sencilla-entrada.ts", salida = ".sello-sencilla.cjs";
  try {
    writeFileSync(entrada, 'export { generarCV, LISTA_PLANTILLAS, PLANTILLAS } from "./lib/cv-generator/plantillas";\nexport { CV_EJEMPLO } from "./lib/cv-generator/ejemplo";\n');
    execFileSync("npx", ["esbuild", entrada, "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = await import(`../${salida}?${Date.now()}`);
    const es = m.generarCV({ ...m.CV_EJEMPLO, templateId: "sencilla", accentColor: "#e11d48" });
    const en = m.generarCV({ ...m.CV_EJEMPLO, templateId: "sencilla", idioma: "en" });
    const checks = {
      "es la primera y la recomendada": m.LISTA_PLANTILLAS[0]?.id === "sencilla" && m.PLANTILLAS.sencilla.recomendada === true,
      "título, datos personales con etiqueta y foto": es.includes(">Currículum vitae<") && es.includes("<b>Nombre y apellidos</b>:") && es.includes('class="foto"'),
      "en blanco y negro: el color elegido no entra": !es.includes("#e11d48"),
      "títulos y etiquetas traducidos": en.includes(">Curriculum Vitae<") && en.includes(">Personal details<") && en.includes("<b>Full name</b>:") && !en.includes(">Datos personales<"),
      "en el móvil se ve aunque las demás estén plegadas": leerFuente("app/app/curriculum/Content.tsx").includes("!activa && !p.recomendada && !verPlantillas"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 100)}`);
    return false;
  } finally {
    for (const f of [entrada, salida]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// PRIVACIDAD (superauditoría del 22 oct 2026). La política decía que los datos
// solo iban a Supabase, Stripe y Resend, con los servidores "en el EEE o con
// garantías equivalentes"; Guzzi va por OpenAI, el CV por Groq, la cámara por
// OpenAI y Google. Un script llevaba escrita una contraseña de Redis (antigua)
// en este repositorio público, y el borrado de cuenta se dejaba la tabla "User"
// del sistema de cuentas anterior.
test("privacidad: la política nombra a quien recibe datos, el borrado es completo y no hay contraseñas en scripts", async () => {
  const politica = leerFuente("app/privacidad/page.tsx");
  const { execFileSync } = await import("node:child_process");
  // git grep sin resultados sale con código 1: eso es lo bueno.
  let contrasenasEnScripts = "";
  try {
    contrasenasEnScripts = execFileSync("git", ["grep", "-nIE", "(REDIS_PASS|PASSWORD|PASS)=['\"][A-Za-z0-9]{8,}['\"]", "--", "scripts"], { stdio: ["ignore", "pipe", "ignore"] }).toString().trim();
  } catch { /* sin resultados */ }
  const checks = {
    "nombra a todos los que reciben datos": ["OpenAI", "Groq", "Google", "Resend", "Supabase", "Stripe", "Hostinger", "RevenueCat", "WhatsApp"].every((n) => politica.includes(n)),
    "no nombra a DeepSeek ni a China (retirado el 23 oct 2026)": !/DeepSeek|China/.test(politica),
    "no dice que solo se comparten con tres": !/únicamente con estos proveedores/.test(politica) && !/Espacio Económico Europeo o cuentan con garantías/.test(politica),
    "dice que hay datos que salen de la UE": politica.includes("salen del Espacio Económico Europeo"),
    "cuenta las fotos, la ubicación y las conversaciones": /miniatura/.test(politica) && /Ubicación:/.test(politica) && /Conversaciones con Guzzi/.test(politica),
    "el borrado de cuenta quita la tabla antigua User": leerFuente("lib/cuenta/borrar-datos.ts").includes(`DELETE FROM "User" WHERE lower(email) = $1`),
    "ninguna contraseña escrita en los scripts": contrasenasEnScripts === "",
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// POR QUÉ SE SUGIERE (superauditoría del 22 oct 2026). La portada decía "Ofertas
// según tu CV" sin decir de qué puestos, y con CV pero sin ofertas cerca dejaba
// el hueco vacío. Los avisos decían "3 nuevas ofertas para ti" sin decir de qué.
test("las sugerencias dicen de qué puesto del CV salen", () => {
  const portada = leerFuente("app/app/bienvenida/BienvenidaClient.tsx");
  const alertas = leerFuente("app/api/push/send-alerts/route.ts");
  const checks = {
    "la API de la portada manda los puestos": leerFuente("app/api/dashboard/route.ts").includes("puestosRecomendadas = puestosDelCv(cvs[0]?.form_data ?? null).slice(0, 3);"),
    "la portada dice de qué puestos salen": portada.includes("De lo que has trabajado ({puestosRecomendadas.join"),
    "y si no hay nada cerca, lo dice": portada.includes('estadoRecomendadas === "sin-ofertas"') && portada.includes("Ahora no hay ofertas de lo tuyo"),
    "el aviso nombra el puesto del CV": alertas.includes("que: puestosDelCv(cv)[0] || oficio") && alertas.includes('const deQue = !alerta.keyword.trim() && puesto?.que'),
    "y el correo y el enlace usan ese puesto": alertas.includes("keyword: palabraAviso,") && alertas.includes("encodeURIComponent(palabraAviso)"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// LA WEB PÚBLICA, RECORRIDA ENTERA (22 oct 2026): las 208 direcciones del mapa
// del sitio responden y tienen título y canonical, pero en "trabajar en" con
// tildes la canonical salía en minúsculas ya codificada (%c3%bc frente al
// %C3%BC del mapa), y /cookies heredaba el título de la portada.
test("web pública: canonical igual que el mapa del sitio y títulos propios", () => {
  const pagina = leerFuente("app/trabajar-en/[pais]/[keyword]/page.tsx");
  return pagina.includes("encodeURIComponent(decodeURIComponent(keyword).toLowerCase())") && !pagina.includes("${keyword.toLowerCase()}")
    && leerFuente("app/cookies/layout.tsx").includes('title: "Política de cookies — BuscayCurra"');
});

// 22 NOV 2026, Michel: «no me muestra el PDF de mi CV». La empresa recibe el PDF
// con la plantilla, pero la ficha del envío enseñaba un resumen en texto. Y la
// plantilla clásica (266 de 348 CV) ponía «📷 Foto» en ese PDF si no había foto.
test("la ficha del envío enseña el CV con su plantilla y la clásica sin foto pone la inicial", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-plantillas-envio.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/cv-generator/plantillas.ts", "--bundle",
      "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"],
      { stdio: "pipe", shell: true });
    const { generarCV } = await import(`../${salida}`);
    const sinFoto = generarCV({ nombre: "ana", templateId: "clasica" });
    const ficha = leerFuente("app/app/envios/[id]/page.tsx");
    const worker = leerFuente("lib/cv-sender/worker.ts");
    const checks = {
      "la clásica sin foto no pone «📷 Foto»": !sinFoto.includes("📷") && sinFoto.includes('class="photo-placeholder">A<'),
      "el worker adjunta el PDF de la plantilla": worker.includes("const html = generarCV(cvData);") && worker.includes("cvBuffer = await generateCVPdf(html);"),
      "la ficha monta el CV igual que el worker": ficha.includes("generarCV(normalizar(envio.cv))") && ficha.includes("srcDoc={htmlVista}"),
      "y se puede descargar en PDF": ficha.includes("descargarCVComoPDF(htmlCV"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (e) {
    console.log(`     ↳ no se pudo probar: ${e.message?.slice(0, 80)}`);
    return false;
  } finally {
    try { unlinkSync(salida); } catch {}
  }
});

// ── CV QUE NO REBOTAN Y PRESENTACIÓN SIN OFERTA (26 nov 2026) ─────────────────
//
// Los CV rebotaban casi un 30 % y llevaban la cuenta de Resend al 3,2 % (al 4 %
// puede parar también las confirmaciones de registro). Michel decidió preguntar
// al servidor de correo de la empresa si el buzón existe antes de mandar; solo
// se para cuando lo afirma, y la pregunta se hace desde el VPS por IPv6 porque
// el puerto 25 por IPv4 está cortado. Y sin oferta, la persona se presenta:
// «Hola, soy…», no «Candidatura espontánea»; la carta que aprueba es la que sale.
test("los CV no se mandan a buzones que no existen y sin oferta la persona se presenta", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-buzon.cjs", salida2 = "scripts/.tmp-presentacion.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/cv-sender/buzon-existe.ts", "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json",
      `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    execFileSync("npx", ["esbuild", "lib/cv-sender/email-sender.ts", "--bundle", "--format=cjs", "--platform=node", "--tsconfig=tsconfig.json",
      `--outfile=${salida2}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const b = await import(`../${salida}?${Date.now()}`);
    const e = await import(`../${salida2}?${Date.now()}`);
    const no = b.respuestaDeBuzonInexistente;
    const datos = { userName: "Ana López", userEmail: "ana@correo.es", cvPdfBuffer: Buffer.from("x") };
    const sin = e.buildCVEmailHTML(datos, "Hola, soy Ana López", "Bar Pepe", undefined, { puesto: "Camarera" });
    const con = e.buildCVEmailHTML(datos, "Hola", "Bar Pepe");
    const personalizador = leerFuente("lib/cv-sender/cv-personalizer.ts");
    const worker = leerFuente("lib/cv-sender/worker.ts");
    const send = leerFuente("app/api/cv-sender/send/route.ts");
    const checks = {
      // Respuestas reales: Gmail, Microsoft 365 (bloqueo por directorio), Postfix.
      "«no existe» solo cuando el servidor lo dice": no("550 5.1.1 The email account that you tried to reach does not exist") && no("550 5.4.1 Recipient address rejected: Access denied. AS(201806281)")
        && no("550 5.1.1 <x@y.es>: Recipient address rejected: User unknown in virtual mailbox table") && no("550 Unroutable address") && no("550 Unrouteable address"),
      "un rechazo por política, una espera o un sí no son «no existe»": !no("550 5.7.1 Service unavailable, Client host blocked using Spamhaus") && !no("450 4.2.0 Greylisted, try again")
        && !no("250 2.1.5 Recipient OK") && !no("553 5.1.8 <>: Sender address rejected: Domain not found") && !no("554 5.7.1 Relay access denied"),
      "la pregunta va al servicio del VPS (IPv6) y sin él se manda": leerFuente("lib/cv-sender/buzon-existe.ts").includes("COMPROBADOR_BUZON_URL") && leerFuente("lib/cv-sender/buzon-existe.ts").includes('if (!r) return "no-se-sabe";')
        && leerFuente("scripts/vps/comprobador-buzon.py").includes("socket.AF_INET6") && leerFuente("scripts/vps/comprobador-buzon.py").includes("una.setdefault(d[0], d)") && !/sendall\(b"DATA/.test(leerFuente("scripts/vps/comprobador-buzon.py")),
      "se comprueba antes de mandar y no gasta envío": /const buzon = await comprobarBuzon\(email\);\s*if \(buzon === "no-existe"\)/.test(leerFuente("lib/cv-sender/direccion-segura.ts")),
      // 30 nov 2026: servidores que dicen que sí a todo (3 de los 4 rebotes de genéricas desde el 27 nov).
      "si dice que sí, se pregunta por una inventada; si también, no vale": await (async () => {
        const dnsMod = await import("node:dns");
        const mxReal = dnsMod.promises.resolveMx, fetchReal = globalThis.fetch;
        const entorno = { url: process.env.COMPROBADOR_BUZON_URL, secreto: process.env.ADMIN_SECRET };
        let respuestas, preguntas;
        // Las pruebas van en paralelo: lo que no es de esta, pasa tal cual.
        dnsMod.promises.resolveMx = async (d, ...resto) => (d === "empresa.es" ? [{ exchange: "mx.empresa.es", priority: 10 }] : mxReal(d, ...resto));
        globalThis.fetch = async (u, ...resto) => {
          if (!String(u).startsWith("http://comprobador/rcpt?")) return fetchReal(u, ...resto);
          const email = new URL(String(u)).searchParams.get("email") || "";
          preguntas.push(email);
          const r = email.startsWith("zz-no-existe-") ? respuestas.inventada : respuestas.real;
          return r === undefined ? new Response("", { status: 502 }) : new Response(JSON.stringify({ respuesta: r }), { status: 200 });
        };
        process.env.COMPROBADOR_BUZON_URL = "http://comprobador"; process.env.ADMIN_SECRET = "x";
        const probar = async (real, inventada) => { respuestas = { real, inventada }; preguntas = []; return [await b.comprobarBuzonSinCache("rrhh@empresa.es"), preguntas.length]; };
        try {
          const casos = [
            [await probar("250 2.1.5 OK", "550 5.1.1 User unknown"), ["existe", 2]],
            [await probar("250 2.1.5 OK", "250 2.1.5 OK"), ["acepta-todo", 2]],
            [await probar("250 2.1.5 OK", undefined), ["no-se-sabe", 2]],
            [await probar("250 2.1.5 OK", "450 4.2.0 Greylisted"), ["no-se-sabe", 2]],
            [await probar("550 5.1.1 User unknown", "250 OK"), ["no-existe", 1]],
          ];
          return casos.every(([dio, quiere]) => dio[0] === quiere[0] && dio[1] === quiere[1])
            && leerFuente("lib/cv-sender/buzon-existe.ts").includes("const clave = `buzon:v2:${email.trim().toLowerCase()}`;");
        } finally {
          dnsMod.promises.resolveMx = mxReal; globalThis.fetch = fetchReal;
          if (entorno.url === undefined) delete process.env.COMPROBADOR_BUZON_URL; else process.env.COMPROBADOR_BUZON_URL = entorno.url;
          if (entorno.secreto === undefined) delete process.env.ADMIN_SECRET; else process.env.ADMIN_SECRET = entorno.secreto;
        }
      })(),
      "sin oferta, el correo dice «Hola, soy …» y que escribe por su cuenta": sin.includes("Hola, soy Ana López") && sin.includes("os escribe por su cuenta") && !sin.includes("Candidatura —"),
      "con oferta, como siempre": con.includes("Candidatura — Bar Pepe") && !con.includes("os escribe por su cuenta"),
      "la presentación no habla de ofertas ni de «candidatura espontánea»": personalizador.includes("NO ha publicado ninguna oferta") && personalizador.includes('EVITA A TODA COSTA: "candidatura espontánea"')
        && personalizador.includes("if (/candidatura|oferta|vacante/i.test(r.subjectLine)) r.subjectLine = respaldo.subjectLine;"),
      "el worker elige la presentación sin oferta": worker.includes("const espontanea = !!sinOferta || !jobTitle || /^candidatura espont/i.test(jobTitle);") && worker.includes("await presentacionEspontanea("),
      "la carta que se aprueba es la que sale": worker.includes("coverLetter = cartaAprobada;") && send.includes("cartaAprobada: typeof cartaPersonalizada === \"string\""),
      "las pantallas sin oferta lo dicen": leerFuente("components/AutoSendSetup.tsx").includes("sinOferta: true") && leerFuente("app/app/empresas/page.tsx").includes("sinOferta: true")
        && leerFuente("app/api/gusi/send-cv-local/route.ts").includes("sinOferta: true"),
      "un buzón que no existe se apunta para siempre": leerFuente("app/api/cv-sender/entrega/route.ts").includes(String.raw`5\.1\.1|does ?n[o']t exist`),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (err) {
    console.log(`     ↳ no se pudo probar: ${err.message?.slice(0, 120)}`);
    return false;
  } finally {
    for (const f of [salida, salida2]) { try { unlinkSync(f); } catch { /* da igual */ } }
  }
});

// ── CONSULTAS DESDE LA APP (26 nov 2026) ───────────────────────────────────
//
// Michel: «somos el intermediario; tener nosotros el correo y mandarlo desde
// aquí». La persona manda su consulta al organismo de acreditación de su
// comunidad o pide la plaza al centro de un curso, a su nombre y con su CV si
// quiere. Ningún correo deducido: cada uno sale de una página oficial. Y el
// destino lo pone el servidor: si no, servía para escribir a cualquiera.
test("consultas desde la app: correos oficiales, destino del servidor, topes y privacidad", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const salida = "scripts/.tmp-destinos.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/consultas/destinos.ts", "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const d = await import(`../${salida}?${Date.now()}`);
    const lista = d.ACREDITACION_CCAA;
    const OFICIAL = /@(juntadeandalucia\.es|aragon\.es|asturias\.org|gobiernodecanarias\.org|madrid\.org|navarra\.es|acreditalarioja\.org|[a-z.]*\.gob\.es|[a-z.]*gva\.es|[a-z.]*gencat\.cat|[a-z.]*xunta\.gal|[a-z.]*caib\.es|ibeducacio\.eu|[a-z.]*jcyl\.es|[a-z.]*jccm\.es|[a-z.]*cantabria\.es|[a-z.]*carm\.es|[a-z.]*euskadi\.eus|[a-z.]*juntaex\.es)$/;
    const ruta = leerFuente("app/api/consultas/route.ts");
    const lib = leerFuente("lib/consultas/consultas.ts");
    const checks = {
      "las 17 comunidades, Ceuta y Melilla": lista.length === 19 && new Set(lista.map((o) => o.id)).size === 19,
      "cada correo con su fuente oficial, y ninguno sin ella": lista.every((o) => (o.email ? !!o.fuente && /^https:\/\//.test(o.fuente) : o.fuente === null)),
      "solo correos de la administración": lista.filter((o) => o.email).every((o) => OFICIAL.test(o.email)),
      "toda comunidad tiene su web oficial": lista.every((o) => /^https?:\/\//.test(o.web)),
      "el destino lo pone el servidor, no el navegador": ruta.includes("await destinoDe(tipo,") && !/body\.(email|destino|to)\b/.test(ruta) && lib.includes("to: [d.email]"),
      "exige sesión y correo verificado para mandar": ruta.includes("correoSinVerificar(req)") && ruta.includes("await getUsuario(req)"),
      "topes: 5 al día y una al mismo sitio cada 7 días": lib.includes("export const AL_DIA = 5;") && lib.includes("export const DIAS_ENTRE_REPETIDAS = 7;"),
      "no escribe a un correo que rebota, y la respuesta va a la persona": lib.includes("FROM correos_rebotados") && lib.includes("reply_to: cv.email"),
      "lo que escribe la persona va escapado": lib.includes("escapeHtml(l)") && lib.includes("escapeHtml(cv.email)"),
      "se borra con la cuenta y lo cuenta la privacidad": leerFuente("lib/cuenta/borrar-datos.ts").includes('consulta: "user_id"')
        && leerFuente("app/privacidad/page.tsx").includes("Si mandas una consulta desde la app"),
      "sale en acreditación y en las plazas, sin el mailto de antes": leerFuente("components/cursos/Acreditacion.tsx").includes('<MandarConsulta tipo="acreditacion" />')
        && leerFuente("components/cursos/PlazasCurso.tsx").includes('<MandarConsulta tipo="plaza" plazaId={p.id} compacto />') && !leerFuente("components/cursos/PlazasCurso.tsx").includes("mailto:${p.email}"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } catch (err) {
    console.log(`     ↳ no se pudo probar: ${err.message?.slice(0, 120)}`);
    return false;
  } finally {
    try { unlinkSync(salida); } catch { /* da igual */ }
  }
});

// ── LO CARO NO SE REPITE (27 nov 2026) ─────────────────────────────────────
//
// 832 usuarios y creciendo, en un servidor de 2 núcleos con la carga en 3. En
// un día: 131 cortes contando ofertas por país (fallaba, no se guardaba y cada
// visita lo repetía), 18 en el lote de alertas (y entonces cada alerta lanzaba
// la suya) y el centinela dando «país vacío» cuando lo que pasó es que no pudo
// mirar. Lo caro se guarda, se recalcula una vez a la vez y con margen.
test("lo caro de contar se guarda, se recalcula una vez a la vez y con margen", () => {
  const g = leerFuente("lib/consulta-guardada.ts");
  const pais = leerFuente("lib/job-search/ofertas-por-pais.ts");
  const checks = {
    "con más margen que el pool": /SET LOCAL statement_timeout = \$\{Math\.max\(1000, Math\.floor\(ms\)\)\}/.test(g),
    "uno a la vez, y sin Redis se calcula igual": g.includes("const turno = await incrementar(candado, candadoS);") && g.includes("if (turno > 1 || (turno === 0 && !esperar)) return null;"),
    // 27 nov 2026 (tarde): la cuenta por país tarda 129 s. Lo que tarda minutos
    // no lo espera nadie, y sin Redis (sin candado) no se lanza: cada visita
    // lanzaría la suya y se repetiría el atasco de esa mañana.
    "lo que tarda minutos va por detrás y solo con candado": g.includes("if (!esperar) { void refrescar(); return null; }") && /turno === 0 && !esperar/.test(g),
    // 27 nov 2026: sin esto, al compilar cada página esperaba ~52 s a Redis y
    // la compilación fallaba en /trabajar-en/<país> (más de 60 s por página).
    "al compilar no se espera a Redis ni a la base": /^\s*if \(process\.env\.NEXT_PHASE === "phase-production-build"\) return null;/m.test(g),
    "el candado solo se quita si se puso": g.includes("if (turno === 1) await cacheDel(candado)"),
    "contesta con lo guardado y refresca por detrás": g.includes("if (Date.now() - t > frescoMs) void refrescar();"),
    "la cuenta por país va por detrás, con 300 s de margen y un candado más largo": pais.includes("consultaGuardada(CLAVE,") && pais.includes("300000") && /esperar: false, candadoS: 360/.test(pais),
    "Guzzi usa la misma cuenta": leerFuente("app/api/gusi/chat/route.ts").includes("await ofertasPorPaisComun()") && !leerFuente("app/api/gusi/chat/route.ts").includes("async function consultaGuardada"),
    "el lote de alertas tiene margen": /consultaConMargen<[^>]*>\(\s*unionQuery,\s*batchParams,\s*45000/.test(leerFuente("app/api/push/send-alerts/route.ts")),
    "el centinela cuenta los países con margen": /consultaConMargen<\{ pais: string; n: number \}>\([\s\S]{0,400}60000/.test(leerFuente("app/api/admin/centinela/route.ts")),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// 30 nov 2026: "ofertas parecidas" leía miles de páginas sueltas de JobListing
// por consulta (1.600-2.000 cortadas al día). Ahora busca en ofertas_por_ciudad,
// una fila por ciudad, que se rehace cada noche sin dejar nunca la web sin tabla.
test("ofertas parecidas busca en la tabla por ciudad, que se rehace cada noche sin quedarse sin ella", () => {
  const sql = leerFuente("scripts/vps/ofertas-por-ciudad.sql");
  const sh = leerFuente("scripts/vps/ofertas-por-ciudad.sh");
  const op = leerFuente("lib/job-search/ofertas-parecidas.ts");
  const checks = {
    "se calcula en una tabla aparte": sql.includes("DROP TABLE IF EXISTS ofertas_por_ciudad_nueva;") && sql.includes("CREATE TABLE ofertas_por_ciudad_nueva AS")
      && !/DROP TABLE IF EXISTS ofertas_por_ciudad;/.test(sql),
    "solo las vivas, en orden de fecha": sql.includes(`WHERE "isActive" AND ("expiresAt" > NOW() OR "expiresAt" IS NULL)`) && sql.includes(`array_agg(id ORDER BY "scrapedAt" DESC NULLS LAST, id) AS ids`),
    "el cambio es de golpe, con espera corta y reintentos": sh.includes("BEGIN; DROP TABLE IF EXISTS ofertas_por_ciudad; ALTER TABLE ofertas_por_ciudad_nueva RENAME TO ofertas_por_ciudad;")
      && sh.includes("SET lock_timeout = '5s'") && sh.includes("for intento in 1 2 3 4 5 6") && sh.includes("ON_ERROR_STOP=1"),
    "si el cálculo falla, no se cambia": /if ! "\$\{P\[@\]\}" < .*ofertas-por-ciudad\.sql"; then[\s\S]{0,120}exit 1/.test(sh),
    "programado de noche": /^30 1 \* \* \* \/usr\/bin\/flock -n \/tmp\/ofertas-por-ciudad\.lock bash \/root\/ofertas-por-ciudad\.sh/m.test(leerFuente("scripts/vps/crontab.txt")),
    "las que se enseñan se miran vivas en JobListing": (op.match(/JOIN "JobListing" j ON j\.id = \w\.id\s+WHERE \$\{VIVAS\}/g) || []).length === 2,
    "ya no recorre JobListing por ciudad": !op.includes("CIUDAD_SIN_TILDES"),
  };
  const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
  if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
  return malos.length === 0;
});

// 30 nov 2026: el proceso de la web crece unos 100 MB al día desde el
// despliegue del 27. Para saber qué crece, el vigilante apunta lo que dice el
// propio proceso, sin tocar la base; la página solo contesta con la clave.
test("la memoria del proceso se ve por dentro, solo con la clave, y el vigilante la apunta", () => {
  const r = leerFuente("app/api/admin/memoria/route.ts");
  const v = leerFuente("scripts/vps/vigilante-app.sh");
  return r.includes('if (!secretIguales(req.headers.get("x-admin-secret"), process.env.ADMIN_SECRET))') && r.includes('status: 401')
    && r.includes("m.heapUsed") && r.includes("number_of_detached_contexts") && !/getPool|query\(/.test(r)
    && v.includes("curl -sf --max-time 5 -H @- http://localhost:8892/api/admin/memoria") && v.includes('$(leer ADMIN_SECRET)')
    && /buscaycurra-nextjs 2>\/dev\/null\) \$NODE_MEM" >> \/root\/memoria-app\.log/.test(v);
});

// ── ¿SE LE PUEDE ESCRIBIR? UNA SOLA VERDAD (22 dic 2026) ─────────────────────
//
// Michel: «no me está dando el correo y me está presentando la oferta… son flujos de
// gente que perdemos». La oferta decía «Enviar CV» con un info@ adivinado y el envío se
// negaba al pulsar. Medido: 230.176 ofertas en España, 132.000 con correo, y solo a
// 28.788 se les podía escribir. Casos reales de ese día.
test("la oferta y el envío deciden igual a qué correo se puede mandar un CV", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const { createRequire } = await import("node:module");
  const salida = ".sello-correo-enviable.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/job-search/correo-oferta.ts", "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    process.env.CORREO_OFERTA_CJS = `${process.cwd()}/${salida}`;
    const { motivoDe, ENVIABLE, GENERICAS, dominiosSinPegar, recibeCorreo, terminacionReal } = createRequire(import.meta.url)("./vps/correos-enviables.js");
    const nada = { entregados: new Set(), rebotados: new Set(), buzones: new Map(), deSuWeb: new Set(), sinCorreo: new Set() };
    const dnsDice = (r) => ({ resolveMx: async () => { if (typeof r === "string") throw Object.assign(new Error(r), { code: r }); return r; } });
    const de = (empresa, email, confianza = "media", sabido = {}) => motivoDe({ empresa: empresa.toLowerCase(), pais: "es", email, confianza }, { ...nada, ...sabido });
    const search = leerFuente("app/api/jobs/search/route.ts");
    const checks = {
      "un genérico adivinado espera a comprobarse": de("Prosegur", "info@prosegur.com") === "dudoso" && !ENVIABLE.has("dudoso"),
      "si lo publica en su web, sí": de("Isprox", "info@isprox.com", "media", { deSuWeb: new Set(["isprox\tes\tinfo@isprox.com"]) }) === "web",
      "si ya le llegó un CV o su servidor lo confirma, sí": de("Domestiko.com", "jobs@domestiko.com", "media", { entregados: new Set(["jobs@domestiko.com"]) }) === "entregado"
        && de("Prosegur", "info@prosegur.com", "media", { buzones: new Map([["info@prosegur.com", "existe"]]) }) === "buzon",
      "si lo escribió la empresa en la oferta, sí": de("Bar Pepe", "rrhh@barpepe.es", "alta") === "oferta" && ENVIABLE.has("oferta"),
      // 23 dic 2026: una técnica de Quirón Prevención salía en 639 ofertas de todo Quirónsalud.
      "el correo de una persona o de una oficina, solo en su anuncio": ["lucia.inventada@lhh.com", "bilbao@lhh.com"].every((c) => de("LHH", c, "alta") === "solo_su_oferta" && de("LHH", c) === "no_es_para_cv") && ENVIABLE.has("solo_su_oferta") && de("Soltec", "soltec@soltec.es", "alta") === "oferta",
      "y la búsqueda, la ficha y el reparto lo respetan": search.includes(`ce.enviable AND (ce.motivo <> 'solo_su_oferta' OR "contactEmailConfianza" = 'alta')`)
        && /AND ce\.enviable AND \(ce\.motivo <> 'solo_su_oferta' OR \$\{a\}"contactEmailConfianza" = 'alta'\)/.test(leerFuente("lib/job-search/correo-enviable.ts"))
        && leerFuente("scripts/vps/correo-por-empresa.sql").includes("ce.motivo = 'solo_su_oferta')") && leerFuente("scripts/vps/rastreador-empresas.js").includes("AND b.enviable AND b.motivo <> 'solo_su_oferta')"),
      "una oferta nueva no le quita el «vale» a lo escrito en otra": leerFuente("scripts/vps/correos-enviables.js").includes("AND NOT (correo_estado.motivo IN ('oferta', 'solo_su_oferta') AND EXCLUDED.motivo IN ('dudoso', 'no_es_para_cv'))"),
      "buscar otra vez por la ciudad no tapa lo que ya había salido": search.includes("if (!dbResult.rows.length || locResult.rows.length > dbResult.rows.length) {"),
      "de otra empresa o país, no": de("El Corte Inglés", "info@el-corte-ingles.de") === "no_creible" && de("Michael Page", "enquiries@michaelpage.com.au") === "no_creible",
      "ni si rebotó o no existe, aunque viniera en la oferta": de("Bar Pepe", "rrhh@barpepe.es", "alta", { rebotados: new Set(["rrhh@barpepe.es"]) }) === "rebotado"
        && de("Bar Pepe", "rrhh@barpepe.es", "alta", { buzones: new Map([["rrhh@barpepe.es", "no-existe"]]) }) === "no_existe",
      // 23 dic 2026: el envío se negaba («ese dominio no recibe correo») y la oferta decía «Enviar CV».
      "si el dominio no recibe correo, tampoco": de("Bar Pepe", "rrhh@barpepe.es", "alta", { sinCorreo: new Set(["barpepe.es"]) }) === "no_existe",
      "solo el DNS seguro dice que no recibe; un fallo pasajero no": await recibeCorreo("x.es", dnsDice("ENOTFOUND")) === false && await recibeCorreo("x.es", dnsDice("ENODATA")) === false
        && await recibeCorreo("x.es", dnsDice([{ exchange: "", priority: 0 }])) === false && await recibeCorreo("x.es", dnsDice("ETIMEOUT")) === null && await recibeCorreo("x.es", dnsDice([{ exchange: "mx.x.es", priority: 1 }])) === true,
      // Reales: «…@gmail.com.Para más información», «…@carm.esIndicando», «…@startpeople.frNotre».
      "el correo pegado a la palabra siguiente se despega": [["gmail.com.para", "es", "gmail.com"], ["carm.esindicando", "es", "carm.es"], ["startpeople.frnotre", "fr", "startpeople.fr"], ["jungwirth.co.atoder", "at", "jungwirth.co.at"], ["mercy.com.auwork", "au", "mercy.com.au"], ["digatus.comtel", "de", "digatus.com"]]
        .every(([malo, pais, bueno]) => dominiosSinPegar(malo, pais)[0] === bueno),
      "y ya se corta bien al sacarlo del anuncio": (() => {
        const re = new RegExp(leerFuente("scripts/vps/extraer-desc.sql").match(/regexp_match\(description, '([^']*\[a-z\]\{2,\}\|[^']*)'\)/)[1]);
        return [["CV a rrhh@barpepe.com.Para más información", "rrhh@barpepe.com"], ["RRHH@BARPEPE.ES.Para", "RRHH@BARPEPE.ES"], ["info@barpepe.frNotre équipe", "info@barpepe.fr"], ["Escribe a Seleccion@Bar-Pepe.es.", "Seleccion@Bar-Pepe.es"]].every(([t, c]) => t.match(re)?.[0] === c);
      })(),
      "y uno normal no se toca": dominiosSinPegar("sellmatch.es", "es").length === 0 && dominiosSinPegar("zancott.com.au", "au").length === 0
        && await terminacionReal("company", { resolveNs: async () => ["a"] }) && !await terminacionReal("para", { resolveNs: async () => { throw Object.assign(new Error("x"), { code: "ENOTFOUND" }); } }),
      "aunque salga en su web, no la oficina de otra región": de("Aecom", "hr.middleeast@aecom.com", "media", { deSuWeb: new Set(["aecom\tes\thr.middleeast@aecom.com"]) }) === "no_es_para_cv",
      "a marketing o soporte no se manda un CV": de("Knowmad Mood", "marketing@knowmadmood.com") === "no_es_para_cv" && de("Elastic", "support@elastic.com") === "no_es_para_cv",
      "una dirección propia de selección, sí": de("Eurofirms", "seleccion.zaragoza@eurofirms.es") === "nominal",
      // «Entregado» no bastaba: el buzón tragaba el correo, pero era de un portal, de soporte,
      // de otra empresa o de la oficina de otro país. Todos reales, del 22 dic.
      "aunque se entregue, ni portales ni soporte ni el comité de empresa": [["Cronoshare.com", "jobs@cronoshare.com"], ["Ethos", "support@ethoslife.com"], ["Airbus", "contact.accueil@cseairbus.com"], ["TusClasesParticulares", "info@tusclasesparticulares.com"]]
        .every(([e, c]) => !ENVIABLE.has(de(e, c, "media", { entregados: new Set([c]) }))),
      "ni la oficina de otro país, ni el correo de una persona": ["recrutement@alten.com", "lucia.inventada@alten.com", "hr.canada@alten.com"].every((c) => de("Alten", c) === "no_es_para_cv") && motivoDe({ empresa: "alten", pais: "fr", email: "recrutement@alten.com", confianza: "media" }, nada) === "nominal",
      "Generali no es la Generalitat, ni ABB una cooperativa": de("Generalitat Valenciana", "careers@generali.com") === "no_creible" && de("ABB", "gabbiano@gabbianoservizicoop.org") === "no_creible" && de("Knowmad Mood", "rrhh@knowmadmood.com") !== "no_creible" && de("Grupo Carter", "hola@gruascarter.com") === "nominal",
      "privacidad y quejas, ni aunque salgan en la oferta": ["lopdgrupoeiffage@eiffage.es", "u003cdpo@starkfuture.com", "reclamaciones@primeit.es"].every((c) => de("X", c, "alta") === "no_es_para_cv"),
      "los portales, los mismos en el rastreador": (() => { const suyos = leerFuente("scripts/vps/rastreador-empresas.js").match(/const PORTALES = new Set\(\[([^\]]*)/)[1]; const app = leerFuente("lib/job-search/portales-empleo.ts").match(/const NOMBRES_PORTAL[^{]*\{([^}]*)/)[1].replace(/\/\/.*/g, ""); return [...app.matchAll(/([a-z0-9]+):/g)].every((m) => suyos.includes(`'${m[1]}'`)); })(),
      "el filtro del servidor se compila en cada despliegue": /npx esbuild lib\/job-search\/correo-oferta\.ts [^\n]*--outfile=\/root\/correo-oferta\.nuevo\.cjs/.test(leerFuente("build-deploy.sh")),
      "la misma lista de genéricos que la web": leerFuente("lib/cv-sender/direccion-generica.ts").includes(String(GENERICAS)),
      "la búsqueda pone primero las que se pueden solicitar aquí": search.includes("t.turno NULLS LAST, ") && search.includes("PARTITION BY lower(correo)") && search.includes("LEFT JOIN correo_estado ce") && search.includes("totalDirectas:"),
      "las nuevas cada 10 minutos y todas de madrugada": leerFuente("scripts/vps/correos-nuevas.sh").includes("correos-enviables.js --horas=6") && leerFuente("scripts/vps/mantenimiento-emails.sh").includes("node /root/correos-enviables.js 2>&1"),
      "un buzón confirmado durante la pasada completa no se pierde": /c\.motivo = 'dudoso' AND b\.resultado IN \('existe', 'no-existe'\);\s*COMMIT;/.test(leerFuente("scripts/vps/correos-enviables.js")),
      "comprobar buzones pide el secreto antes de nada": /export async function POST\([^)]*\) \{\s*if \(!secretIguales\(req\.headers\.get\("x-sync-secret"\), process\.env\.ADMIN_SECRET\)\)/.test(leerFuente("app/api/admin/comprobar-buzones/route.ts")),
      "los buzones, de uno en uno, y se para si el puerto está cortado": /for \(const \{ email \} of rows\)/.test(leerFuente("app/api/admin/comprobar-buzones/route.ts")) && leerFuente("app/api/admin/comprobar-buzones/route.ts").includes('if (cuenta["no-se-sabe"] === 3'),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } finally {
    try { unlinkSync(salida); } catch { /* ya no está */ }
  }
});

// ── BUSCAR EN FEMENINO ENCUENTRA LO MISMO (23 dic 2026) ──────────────────────
//
// «dependienta» en Málaga daba 1 oferta, con 47 de «Dependiente/a» en la provincia.
test("quien busca su oficio en femenino ve las mismas ofertas", async () => {
  const { execFileSync } = await import("node:child_process");
  const { unlinkSync } = await import("node:fs");
  const { createRequire } = await import("node:module");
  const salida = ".sello-femenino.cjs";
  try {
    execFileSync("npx", ["esbuild", "lib/job-search/sinonimos-puesto.ts", "--bundle", "--format=cjs", "--platform=node", `--outfile=${salida}`, "--log-level=error"], { stdio: "pipe", shell: true });
    const m = createRequire(import.meta.url)(`../${salida}`);
    const e = (p) => m.expandirPuesto(p);
    const pares = [["dependienta", "dependiente"], ["limpiadora", "limpiador"], ["carretillera", "carretillero"], ["cocinera", "cocinero"], ["cajera", "cajero"], ["conductora", "conductor"], ["encargada", "encargado"], ["psicóloga", "psicólogo"], ["gerocultora", "gerocultor"], ["auxiliar administrativa", "auxiliar administrativo"], ["moza de almacén", "mozo de almacén"], ["jefa de cocina", "jefe de cocina"], ["operaria", "operario"], ["mecánica", "mecánico"]];
    const checks = {
      "del femenino al masculino": pares.every(([f, h]) => e(f).includes(h) && e(f)[0] === f.normalize("NFD").replace(/[\u0300-\u036f]/g, "")),
      "los dos géneros y nada más": m.formasDelPuesto("Encargada").join() === "encargada,encargado" && m.formasDelPuesto("tienda").join() === "tienda" && m.formasDelPuesto("mozo de almacén").join() === "mozo de almacén,moza de almacén",
      "también con varias palabras, en Guzzi y en las alertas": leerFuente("app/api/jobs/search/route.ts").includes("formasDelPuesto(w).map(") && leerFuente("app/api/gusi/chat/route.ts").split("expresionesDePalabraEntera(formasDelPuesto(query), 1)[0]").length === 3 && leerFuente("app/api/push/send-alerts/route.ts").includes("kw: formasDelPuesto(a.keyword).map("),
      "y del masculino al femenino": ["dependiente", "limpiador", "carretillero", "encargado", "gerocultor"].every((h) => e(h).includes(pares.find((p) => p[1] === h)[0])),
      "con los mismos sinónimos de otros países": e("dependienta").includes("shop assistant") && e("limpiadora").includes("cleaner") && e("limpieza").includes("limpiador"),
      "camarero no trae a las camareras de pisos": !e("camarero").includes("camarera"),
      "lo que no es un oficio no cambia": ["limpieza", "electricista", "recepcionista", "comercial", "marketing", "obra", "farmacia"].every((p) => !e(p).some((v) => /^(limpiezo|electricisto|obro|farmacio)$/.test(v)) && e(p)[0] === p),
      "el título lo reconoce": m.tituloCoincide("Dependiente/a Mayoral", "dependienta") && m.tituloCoincide("Limpiador/a de oficinas", "limpieza") && m.tituloCoincide("Carretillero/a", "carretillera") && !m.tituloCoincide("Programador Java", "dependienta"),
    };
    const malos = Object.entries(checks).filter(([, ok]) => !ok).map(([k]) => k);
    if (malos.length) console.log(`     ↳ ${malos.join(" · ")}`);
    return malos.length === 0;
  } finally {
    try { unlinkSync(salida); } catch { /* ya no está */ }
  }
});

// ── TODAS LAS CASILLAS, CON EL MISMO DISEÑO (22 dic 2026) ────────────────────
//
// El alta de empresa tenía la razón social, el NIF, la web y la provincia en blanco: la
// regla solo pintaba las casillas que decían su tipo. Aquí se mira que cualquier tipo de
// casilla que use la app esté en la regla (pruebas/casillas.mjs lo mira en pantalla).
test("ninguna casilla de la app se queda sin el diseño oscuro", async () => {
  const { readdirSync } = await import("node:fs");
  const css = leerFuente("app/globals.css").replace(/\r/g, "");
  const regla = css.slice(css.indexOf("input:not([type]),"), css.indexOf("background: #0f1117 !important;"));
  const propias = new Set(["checkbox", "radio", "range", "file", "hidden", "submit", "button"]);
  const sin = [];
  for (const f of ["app", "components"].flatMap((d) => readdirSync(d, { recursive: true }).map((x) => `${d}/${x}`)).filter((x) => x.endsWith(".tsx"))) {
    for (const m of leerFuente(f).matchAll(/<input\b[^]*?\btype="([a-z-]+)"/g)) {
      if (!propias.has(m[1]) && !regla.includes(`input[type="${m[1]}"]`)) sin.push(`${f}: ${m[1]}`);
    }
  }
  if (sin.length) console.log(`     ↳ ${sin.slice(0, 5).join(" · ")}`);
  return sin.length === 0 && regla.startsWith("input:not([type]),") && css.includes(":root { color-scheme: dark; }");
});

await Promise.all(pendientes);

console.log(`\n${'═'.repeat(50)}`);
console.log(`  ✅ Passed: ${passed}  ❌ Failed: ${failed}`);
console.log(`${'═'.repeat(50)}\n`);

// SIN process.exit(). En Windows, cortar el proceso mientras libuv todavía está
// cerrando las conexiones de los fetch revienta con
//
//     Assertion failed: !(handle->flags & UV_HANDLE_CLOSING), src\win\async.c
//
// y el sello acababa devolviendo un código 127 con CERO fallos. Un sello que
// revienta al salir no protege: da un fallo que no existe y para el despliegue
// por nada. Marcando exitCode, Node cierra lo que tenga pendiente y se va con
// el código correcto.
process.exitCode = failed > 0 ? 1 : 0;
