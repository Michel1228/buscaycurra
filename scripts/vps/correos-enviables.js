// ¿A qué correos de las ofertas se les puede mandar un CV? (tabla correo_estado)
//
// POR QUÉ (22 dic 2026, Michel: «no me está dando el correo y me está presentando
// la oferta… arreglarlo de raíz, son flujos de gente que perdemos»). Medido ese día
// en España: el 57 % de las ofertas tenía correo, pero 101.000 de 132.000 eran
// genéricos adivinados (info@, empleo@…) y muchos de otra empresa. La oferta decía
// «Enviar CV» y, al pulsar, el envío contestaba que no. Aquí se decide UNA vez, y lo
// leen la búsqueda, la ficha y el envío: si no se puede, la oferta lleva directa a
// inscribirse en su web.
//
// Un correo vale si es creíble para esa empresa y país (lib/job-search/correo-oferta.ts) y:
//   oferta     la empresa lo escribió en una oferta suya y es un buzón de personal o de contacto
//   solo_su_oferta  lo escribió, pero es de una persona o de una oficina: vale en los anuncios
//              que lo llevan escrito (contactEmailConfianza 'alta') y en ninguno más. El 23 dic
//              una técnica de Quirón Prevención salía en 639 ofertas de todo Quirónsalud
//   web        lo publica en su propia web (rastreador-empresas.js)
//   entregado  ya le llegó un CV
//   buzon      su servidor de correo confirma que el buzón existe (/api/admin/comprobar-buzones)
//   nominal    un buzón de personal o de contacto que no es de los adivinados
//              (seleccion.madrid@, hola@…): de estos rebota 1 de cada 18
// Que un buzón trague el correo no basta: el 22 dic había CV «entregados» en soporte,
// prensa, privacidad o el comité de Airbus. Si la empresa no lo escribió en su oferta ni
// lo publica en su web, tiene que ser un buzón de personal o de contacto.
// Los genéricos creíbles sin confirmar quedan como «dudoso», a la espera de comprobarse.
//
// Y EL DOMINIO TIENE QUE RECIBIR CORREO (23 dic 2026): el envío ya lo miraba y se negaba,
// pero la oferta decía «Enviar CV». Se pregunta al DNS y se guarda en correo_dominio. Si no
// recibe, casi siempre es que el correo se cortó mal del anuncio («…@gmail.com.Para más
// información» se guardaba gmail.com.para): si quitando lo pegado hay un dominio que sí
// recibe, se corrige en la oferta.
//
// Uso:  node correos-enviables.js                todas las ofertas vivas (madrugada)
//       node correos-enviables.js --horas=6      solo las recién entradas (cada 10 min)
//       … --prueba                               cuenta y no guarda
'use strict';
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const dns = require('node:dns').promises;

const ENV = '/root/.openclaw/workspace/buscaycurra-unified/.env.local';
const { correoCreibleParaOferta } = require(process.env.CORREO_OFERTA_CJS || '/root/correo-oferta.cjs');
const { buzonParaCv } = require('./rastreador-empresas.js');
// La misma lista que lib/cv-sender/direccion-generica.ts (el sello comprueba que son iguales).
const GENERICAS = /^(empleo|empleos|trabajo|info|informacion|rrhh|hr|jobs|careers|talento|seleccion|contacto|recursoshumanos)$/i;
// Ni aunque salgan en el texto de la oferta: privacidad, quejas, accesibilidad, no contestar.
const NUNCA = /privac|dpo\b|lopd|rgpd|gdpr|protecci?ond|dataprot|tratamiento|subjectrequest|reclamaci|no-?reply|donotreply|abuse|webmaster|accessib|accommodation|unsubscribe|^u003|\.\./i;
const DIRECCION = /^[a-z0-9][a-z0-9._%+-]*@[a-z0-9-]+(\.[a-z0-9-]+)+$/;

const TABLAS = `
  CREATE TABLE IF NOT EXISTS correo_estado (
    empresa text NOT NULL, pais text NOT NULL, email text NOT NULL,
    enviable boolean NOT NULL, motivo text NOT NULL, ofertas int NOT NULL DEFAULT 1,
    actualizado_en timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (empresa, pais, email));
  CREATE INDEX IF NOT EXISTS idx_correo_estado_email ON correo_estado (email);
  CREATE TABLE IF NOT EXISTS correo_buzon (
    email text PRIMARY KEY, resultado text NOT NULL, comprobado_en timestamptz NOT NULL DEFAULT now());
  CREATE TABLE IF NOT EXISTS correo_dominio (
    dominio text PRIMARY KEY, recibe boolean NOT NULL, comprobado_en timestamptz NOT NULL DEFAULT now());
`;

const sinEscapar = (s) => s.replace(/\\([tnr\\])/g, (_, c) => ({ t: '\t', n: '\n', r: '\r', '\\': '\\' })[c]);

/** Por qué se puede (o no) escribir a este correo. Sin base de datos: se prueba en el sello. */
function motivoDe({ empresa, pais, email, confianza }, { entregados, rebotados, buzones, deSuWeb, sinCorreo }) {
  if (!correoCreibleParaOferta(email, empresa, pais, confianza)) return 'no_creible';
  if (rebotados.has(email)) return 'rebotado';
  const [local, dominio] = email.split('@');
  if (buzones.get(email) === 'no-existe' || sinCorreo.has(dominio)) return 'no_existe';
  if (!DIRECCION.test(email) || NUNCA.test(local)) return 'no_es_para_cv';
  // El buzón que se llama como la empresa (soltec@soltec.es) es su correo general.
  const conSuNombre = local.length >= 4 && dominio.split('.')[0] === local && empresa.normalize('NFD').replace(/[^a-z0-9]/g, '') === local;
  const deTodaLaEmpresa = buzonParaCv(email, pais) || conSuNombre;
  if (confianza === 'alta') return deTodaLaEmpresa ? 'oferta' : 'solo_su_oferta';
  if (!deTodaLaEmpresa) return 'no_es_para_cv';
  if (deSuWeb.has(`${empresa}\t${pais}\t${email}`)) return 'web';
  if (entregados.has(email)) return 'entregado';
  if (buzones.get(email) === 'existe') return 'buzon';
  return GENERICAS.test(local) ? 'dudoso' : 'nominal';
}
const ENVIABLE = new Set(['oferta', 'solo_su_oferta', 'entregado', 'web', 'buzon', 'nominal']);

/** Con el dominio pegado a la palabra siguiente del anuncio, los que podrían ser el bueno. */
function dominiosSinPegar(dominio, pais) {
  const partes = dominio.split('.'), ultima = partes.pop();
  // «barpepe.frnotre» → barpepe.fr. Solo terminaciones comunes o la del país de la oferta.
  const fin = ['com', 'net', 'org', 'info', pais].find((t) => ultima.startsWith(t) && ultima !== t);
  const cortado = fin ? [[...partes, fin].join('.')] : [];
  // «gmail.com.para» → gmail.com. Con dos letras no: «empresa.com.au» puede ser de otra empresa.
  const entero = partes.length >= 2 && ultima.length > 2 ? [partes.join('.')] : [];
  // En España, «empresa.com.estamos» es empresa.com; fuera, «empresa.com.auwork» es .com.au.
  return pais === 'es' ? [...entero, ...cortado] : [...cortado, ...entero];
}

/** ¿El dominio recibe correo? null si el DNS no lo dice con seguridad (igual que dominioSinCorreo en la web). */
async function recibeCorreo(dominio, resolver = dns) {
  try {
    const mx = await resolver.resolveMx(dominio);
    return mx.some((r) => r.exchange && r.exchange !== '.');
  } catch (e) {
    return e.code === 'ENOTFOUND' || e.code === 'ENODATA' ? false : null;
  }
}

/** ¿Existe esa terminación? «.company» sí (no hay nada pegado); «.para» o «.frnotre», no. */
async function terminacionReal(t, resolver = dns) {
  try { await resolver.resolveNs(t); return true; } catch (e) { return e.code !== 'ENOTFOUND'; }
}

/** Pregunta al DNS por los dominios que no se conocen y los apunta en `sabidos` (dominio → recibe). */
async function mirarDominios(dominios, sabidos, resolver = dns) {
  const cola = [...new Set(dominios)].filter((d) => !sabidos.has(d)), nuevos = [];
  const hasta = Date.now() + 8 * 60 * 1000;
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (cola.length && Date.now() < hasta) {
      const d = cola.pop(), r = await recibeCorreo(d, resolver);
      if (r !== null) { sabidos.set(d, r); nuevos.push([d, r]); }
    }
  }));
  return nuevos;
}

function psql(sql, entrada = '') {
  const r = spawnSync('docker', ['exec', '-i', 'buscaycurra-db', 'psql', '-U', 'buscaycurra', '-d', 'buscaycurra', '-qtA', '-v', 'ON_ERROR_STOP=1'],
    { input: sql + entrada, encoding: 'utf8', maxBuffer: 512 * 1024 * 1024, timeout: 12 * 60 * 1000 });
  if (r.status !== 0) throw new Error((r.stderr || r.error?.message || 'psql falló').trim().slice(0, 300));
  return r.stdout.split('\n').filter(Boolean);
}

/** Los correos a los que ya llegó un CV y los que rebotaron en firme (cv_sends, en Supabase). */
async function historialDeEnvios() {
  const env = fs.readFileSync(ENV, 'utf8');
  const v = (k) => (env.match(new RegExp(`^${k}=(.*)$`, 'm'))?.[1] || '').trim().replace(/^['"]|['"]$/g, '');
  const url = v('NEXT_PUBLIC_SUPABASE_URL'), clave = v('SUPABASE_SERVICE_ROLE_KEY');
  const entregados = new Set(), veces = new Map(), firmes = new Set();
  for (let desde = 0; ; desde += 1000) {
    const r = await fetch(`${url}/rest/v1/cv_sends?select=company_email,status,motivo_rebote&status=in.(entregado,visto,rebotado)&order=id&offset=${desde}&limit=1000`,
      { headers: { apikey: clave, Authorization: `Bearer ${clave}` }, signal: AbortSignal.timeout(20000) });
    if (!r.ok) throw new Error(`cv_sends: HTTP ${r.status}`);
    const filas = await r.json();
    for (const f of filas) {
      const e = (f.company_email || '').trim().toLowerCase();
      if (!e) continue;
      if (f.status !== 'rebotado') { entregados.add(e); continue; }
      veces.set(e, (veces.get(e) || 0) + 1);
      if (veces.get(e) >= 2 || /hard bounce|spam/i.test(f.motivo_rebote || '')) firmes.add(e);
    }
    if (filas.length < 1000) break;
  }
  return { entregados, rebotados: firmes };
}

async function main(args) {
  const horas = Number((args.find((a) => /^--horas=\d+$/.test(a)) || '').slice(8)) || 0;
  const prueba = args.includes('--prueba');
  const inicio = Date.now();
  if (!prueba) psql(TABLAS);
  const hay = (t) => psql(`SELECT to_regclass('${t}') IS NOT NULL;`)[0] === 't';
  const { entregados, rebotados } = await historialDeEnvios();
  const buzones = new Map(hay('correo_buzon') ? psql('SELECT email, resultado FROM correo_buzon;').map((l) => l.split('|')) : []);
  const deSuWeb = new Set(psql(`COPY (SELECT lower(empresa), lower(pais), lower(email) FROM empresa_rastreo WHERE COALESCE(email,'') <> '') TO STDOUT;`));
  const filas = psql(`COPY (
    SELECT COALESCE(lower(company),''), lower(country), lower("contactEmail"),
           count(*) FILTER (WHERE "contactEmailConfianza" = 'alta'), count(*)
      FROM "JobListing"
     WHERE "isActive" = true AND ("expiresAt" > now() OR "expiresAt" IS NULL)
       AND COALESCE("contactEmail",'') <> '' AND country IS NOT NULL
       ${horas ? `AND "createdAt" > now() - interval '${horas} hours'` : ''}
     GROUP BY 1, 2, 3) TO STDOUT;`);
  // Los dominios: lo ya preguntado vale un mes; lo que no recibía, una semana.
  const sabidos = new Map(hay('correo_dominio') ? psql(`SELECT dominio, recibe FROM correo_dominio
    WHERE comprobado_en > now() - CASE WHEN recibe THEN interval '30 days' ELSE interval '7 days' END;`).map((l) => { const [d, r] = l.split('|'); return [d, r === 't']; }) : []);
  const datos = { entregados, rebotados, buzones, deSuWeb, sinCorreo: { has: (d) => sabidos.get(d) === false } };
  const leidas = filas.map((l) => {
    const [empresa, pais, email, escritas, n] = l.split('\t');
    return { empresa, pais, email, n: Number(n), escritas: Number(escritas), confianza: Number(escritas) ? 'alta' : 'media' };
  });
  const motivo = (f) => motivoDe({ ...f, empresa: sinEscapar(f.empresa), email: sinEscapar(f.email) }, datos);
  // Solo los de correos a los que se escribiría o que esperan confirmación.
  const interesan = leidas.filter((f) => DIRECCION.test(f.email) && ['dudoso', ...ENVIABLE].includes(motivo(f)));
  const nuevos = await mirarDominios(interesan.map((f) => f.email.split('@')[1]), sabidos);
  const finales = new Map();
  const rotas = [];
  for (const f of interesan.filter((x) => sabidos.get(x.email.split('@')[1]) === false)) {
    const fin = f.email.split('.').pop();
    if (!finales.has(fin)) finales.set(fin, await terminacionReal(fin));
    if (!finales.get(fin)) rotas.push({ f, opciones: dominiosSinPegar(f.email.split('@')[1], f.pais) });
  }
  nuevos.push(...await mirarDominios(rotas.flatMap((x) => x.opciones), sabidos));
  const arreglos = [];
  for (const { f, opciones } of rotas) {
    const bueno = opciones.find((d) => sabidos.get(d));
    if (!bueno) continue;
    const email = `${f.email.split('@')[0]}@${bueno}`;
    arreglos.push([f.email, email].join('\t'));
    f.email = email;
  }
  if (!prueba && nuevos.length) psql(`CREATE TEMP TABLE d (dominio text, recibe boolean);
COPY d FROM STDIN;
${nuevos.map(([d, r]) => `${d}\t${r ? 't' : 'f'}`).join('\n')}
\\.
INSERT INTO correo_dominio (dominio, recibe) SELECT DISTINCT ON (dominio) dominio, recibe FROM d
ON CONFLICT (dominio) DO UPDATE SET recibe = EXCLUDED.recibe, comprobado_en = now();`);
  if (!prueba && arreglos.length) psql(`CREATE TEMP TABLE a (malo text, bueno text);
COPY a FROM STDIN;
${[...new Set(arreglos)].join('\n')}
\\.
WITH lote AS (
  SELECT j.id, a.bueno FROM "JobListing" j JOIN (SELECT malo, min(bueno) AS bueno FROM a GROUP BY 1) a ON lower(j."contactEmail") = a.malo
   WHERE j."isActive" = true${horas ? ` AND j."createdAt" > now() - interval '${horas} hours'` : ''}
     FOR UPDATE OF j SKIP LOCKED)
UPDATE "JobListing" j SET "contactEmail" = lote.bueno FROM lote WHERE j.id = lote.id;`);
  const cuenta = {}, salida = [];
  const suma = (k, es, n) => { const c = (cuenta[k] ??= { ofertas: 0, es: 0 }); c.ofertas += n; if (es) c.es += n; };
  for (const f of leidas) {
    const m = motivo(f);
    const copias = m === 'solo_su_oferta' ? f.n - f.escritas : 0;
    suma(m, f.pais === 'es', f.n - copias);
    if (copias) suma('copiado_de_otra_oferta', f.pais === 'es', copias);
    salida.push([f.empresa, f.pais, f.email, ENVIABLE.has(m) ? 't' : 'f', m, f.n].join('\t'));
  }
  if (!prueba && salida.length) {
    const cargar = `BEGIN; CREATE TEMP TABLE nuevo (empresa text, pais text, email text, enviable boolean, motivo text, ofertas int) ON COMMIT DROP;
COPY nuevo FROM STDIN;
${salida.join('\n')}
\\.
${horas ? '' : `DELETE FROM correo_estado c WHERE NOT EXISTS (SELECT 1 FROM nuevo n WHERE (n.empresa, n.pais, n.email) = (c.empresa, c.pais, c.email));`}
INSERT INTO correo_estado (empresa, pais, email, enviable, motivo, ofertas)
SELECT DISTINCT ON (empresa, pais, email) empresa, pais, email, enviable, motivo, sum(ofertas) OVER (PARTITION BY empresa, pais, email) FROM nuevo ORDER BY empresa, pais, email, enviable DESC
ON CONFLICT (empresa, pais, email) DO UPDATE SET enviable = EXCLUDED.enviable, motivo = EXCLUDED.motivo,
  ${horas ? '' : 'ofertas = EXCLUDED.ofertas,'} actualizado_en = now()
 WHERE ${horas
    // Las recién entradas solo llevan la copia: que la empresa lo escribió en un anuncio de
    // hace días no se ve desde aquí, y se perdía el «vale» hasta la madrugada (23 dic 2026).
    ? "correo_estado.motivo <> EXCLUDED.motivo AND NOT (correo_estado.motivo IN ('oferta', 'solo_su_oferta') AND EXCLUDED.motivo IN ('dudoso', 'no_es_para_cv'))"
    : 'correo_estado.motivo <> EXCLUDED.motivo OR correo_estado.ofertas <> EXCLUDED.ofertas'};
-- La pasada completa dura minutos: los buzones confirmados mientras tanto (Glovo, 23 dic) no se pierden.
UPDATE correo_estado c SET enviable = b.resultado = 'existe', motivo = CASE b.resultado WHEN 'existe' THEN 'buzon' ELSE 'no_existe' END, actualizado_en = now()
  FROM correo_buzon b WHERE b.email = c.email AND c.motivo = 'dudoso' AND b.resultado IN ('existe', 'no-existe');
COMMIT;`;
    psql(cargar);
  }
  const total = Object.entries(cuenta).filter(([k]) => ENVIABLE.has(k)).reduce((a, [, c]) => ({ o: a.o + c.ofertas, es: a.es + c.es }), { o: 0, es: 0 });
  console.log(`${new Date().toISOString().slice(0, 19).replace('T', ' ')} ${horas ? `últimas ${horas} h` : 'todas'}: ${salida.length} parejas empresa-correo; se puede escribir en ${total.o} ofertas (${total.es} en España); ${nuevos.length} dominios preguntados, ${arreglos.length} correos despegados; ${Math.round((Date.now() - inicio) / 1000)} s${prueba ? ' [prueba, sin guardar]' : ''}`);
  if (!horas || prueba) console.log('  ' + Object.entries(cuenta).sort((a, b) => b[1].ofertas - a[1].ofertas).map(([k, c]) => `${k} ${c.ofertas} (ES ${c.es})`).join(' · '));
}

if (require.main === module) main(process.argv.slice(2)).catch((e) => { console.error(`correos-enviables: ${e.message}`); process.exitCode = 1; });
module.exports = { motivoDe, ENVIABLE, GENERICAS, dominiosSinPegar, recibeCorreo, terminacionReal };
