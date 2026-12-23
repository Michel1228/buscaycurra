// Rastrea webs oficiales para completar correos de ofertas sin contacto.
// POR QUÉ (20 dic 2026): un correo equivocado puede enviar un CV a otra empresa.
//
// --conocidas (22 dic 2026): las empresas de España que YA tienen correo, pero uno
// adivinado al que no se puede escribir (correo_estado). Se mira primero la web de ese
// mismo dominio y, si la empresa publica un correo, sustituye al adivinado. El de antes
// queda en empresa_rastreo.email_anterior, para poder deshacerlo.
'use strict';

const dns = require('node:dns').promises;
const { execFileSync } = require('node:child_process');

const USER_AGENT_WIKIDATA = 'BuscayCurraBot/1.0 (https://buscaycurra.es)';
const MAX_HTTP_POR_EMPRESA = 12;
const MAX_PAGINAS = 8;
const MAX_BYTES = 300 * 1024;
const MAX_REDIRECTS = 3;
const MAX_DURACION_MS = 20 * 60 * 1000;
const TIMEOUT_SELECCION_MS = 180 * 1000;
const TIMEOUT_GUARDADO_MS = 30 * 1000;
const SUFIJOS = /\b(GmbH|AG|SE|KG|OHG|e\.G\.|eG|GbR|UG|LLC|Inc\.?|Ltd\.?|Limited|Corp\.?|Corporation|PLC|LLP|S\.L\.U\.?|S\.L\.?|S\.A\.?|SA|SLU?|AB|AS|ApS|Oy|s\.r\.o\.?|B\.V\.?|BV|NV|S\.A\.S\.?|SAS|S\.p\.A\.?|SpA|A\/S|K\/S|I\/S|Pty|Sdn|Co\.?|Company|LDA|e\.V\.?|eV)\b/gi;
const GENERIC_BASES = new Set([
  'the', 'a', 'an', 'and', 'of', 'in', 'on', 'to', 'en', 'de', 'la', 'el', 'ver',
  'non', 'health', 'healthcare', 'care', 'medical', 'european', 'europe', 'office',
  'deputy', 'secretary', 'director', 'manager', 'general', 'worth', 'temporary', 'temp',
  'house', 'home', 'group', 'grupo', 'empresa', 'empresas', 'company', 'companies',
  'importante', 'confidencial', 'confidential', 'international', 'global', 'national',
  'federal', 'government', 'public', 'private', 'business', 'solutions', 'solution',
  'services', 'service', 'contact', 'forum', 'region', 'groupe', 'gruppo', 'gruppe',
  'sector', 'centre', 'center', 'job', 'jobs', 'hotel', 'water', 'technology', 'tech',
  'university', 'australian', 'ministere', 'ministry', 'careers', 'career', 'talent',
  'talents', 'staffing', 'employment', 'recruitment', 'recruiting', 'personnel',
  'consulting', 'consultancy', 'agency', 'interim', 'corporate', 'corporation',
  'enterprise', 'enterprises', 'ventures', 'partners', 'network', 'systems', 'data',
  'digital', 'media', 'software', 'industries', 'industry', 'industrial', 'commercial',
  'trade', 'retail', 'market', 'markets', 'finance', 'financial', 'capital', 'investment',
  'insurance', 'banking', 'education', 'school', 'academy', 'training', 'institute',
  'foundation', 'association', 'community', 'support', 'express', 'premium', 'universal',
  'central', 'standard', 'modern', 'asia', 'africa', 'america', 'canada', 'german',
  'french', 'spanish', 'italian', 'british', 'polish', 'dutch', 'swiss', 'nordic',
  'scandinavian', 'clinic', 'hospital', 'holding', 'holdings', 'services',
]);
const PORTALES = new Set([
  'superprof', 'superprofsas', 'placements24', 'nlwerkt', 'directemploi', 'freework',
  'jobgether', 'jobgethersrl', 'francetravail', 'cronoshare', 'ernesto', 'sitly',
  'collectivework', 'jobslimnl', 'mercor', 'jobbydoo', 'jobtome', 'yoopies', 'jooble',
  'talantir', 'babysits', 'hosteleo', 'ziprecruiter', 'meteojob',
  'tusclasesparticulares', 'gendajob',
]);
const RELLENO = [
  'empresa europea', 'empresa', 'company', 'ver en oferta', 'confidencial',
  'confidential', 'n/a', 'na', 'sin especificar', 'no especificado', 'private',
  'empresa confidencial', 'recruiter', 'recruitment', 'agency', 'ett', '-', '.',
];
const TLD_DEL_PAIS = {
  uk: ['co.uk', 'uk'], us: [], au: ['com.au'], nz: ['co.nz'], za: ['co.za'],
  br: ['com.br'], mx: ['com.mx'], ar: ['com.ar'], in: ['in', 'co.in'],
  es: ['es', 'cat', 'eus', 'gal'],
};
const IDIOMAS_PAIS = {
  es: ['es', 'ca', 'eu', 'gl'],
  mx: ['es'], ar: ['es'], co: ['es'], cl: ['es'], pe: ['es'], ec: ['es'],
  uy: ['es'], cr: ['es'], pa: ['es'], do: ['es'], gt: ['es'], sv: ['es'], hn: ['es'],
  br: ['pt'], pt: ['pt'], fr: ['fr'], be: ['fr', 'nl'], ch: ['de', 'fr', 'it'],
  de: ['de'], at: ['de'], it: ['it'], nl: ['nl'], pl: ['pl'],
  uk: ['en'], us: ['en'], ie: ['en'], au: ['en'], nz: ['en'], ca: ['en'],
  in: ['en'], za: ['en'], sg: ['en'],
};
const NOMBRES_PAIS = {
  es: ['españa', 'spain'], uk: ['reino unido', 'united kingdom', 'uk'],
  us: ['estados unidos', 'united states', 'usa'], au: ['australia'],
  nz: ['nueva zelanda', 'new zealand'], za: ['sudáfrica', 'south africa'],
  br: ['brasil', 'brazil'], mx: ['méxico', 'mexico'], ar: ['argentina'],
  in: ['india'], fr: ['francia', 'france'], de: ['alemania', 'germany'],
  it: ['italia', 'italy'], nl: ['países bajos', 'netherlands'],
  pl: ['polonia', 'poland'], pt: ['portugal'], be: ['bélgica', 'belgium'],
  ch: ['suiza', 'switzerland'], at: ['austria'], ie: ['irlanda', 'ireland'],
  ca: ['canadá', 'canada'], sg: ['singapur', 'singapore'],
};
const WIKIDATA_PAIS = {
  Q29: 'es', Q30: 'us', Q183: 'de', Q142: 'fr', Q145: 'uk', Q16: 'ca',
  Q38: 'it', Q155: 'br', Q96: 'mx', Q414: 'ar', Q408: 'au', Q664: 'nz',
  Q39: 'ch', Q55: 'nl', Q36: 'pl', Q45: 'pt', Q31: 'be', Q40: 'at',
  Q668: 'in', Q258: 'za', Q27: 'ie', Q34: 'se', Q35: 'dk', Q20: 'no',
  Q33: 'fi', Q28: 'hu', Q41: 'gr', Q32: 'lu', Q37: 'lt', Q211: 'lv',
  Q213: 'cz', Q212: 'ua', Q191: 'ee', Q221: 'mk', Q218: 'ro', Q224: 'hr',
};
const PRIORIDAD_CORREO = [
  'rrhh', 'recursoshumanos', 'empleo', 'seleccion', 'trabajo', 'trabajaconnosotros',
  'talento', 'cv', 'curriculum', 'jobs', 'careers', 'recruiting', 'hr', 'personal',
  'bewerbung', 'karriere', 'recrutement', 'lavoro',
  'info', 'contacto', 'contact', 'hola', 'hello', 'oficina', 'administracion', 'general',
];
const RAICES_CORREO_PERMITIDAS = [
  'recursoshumanos', 'trabajaconnosotros', 'recruitment', 'recruiting',
  'seleccion', 'curriculum', 'administracion', 'informacion', 'contacto',
  'empleos', 'empleo', 'talento', 'trabajo', 'bewerbung', 'recrutement',
  'karriere', 'careers', 'career', 'personal', 'recepcion', 'general',
  'oficina', 'contact', 'hello', 'hola', 'lavoro', 'rrhh', 'jobs', 'job',
  'cv', 'hr', 'info', 'talent', 'escribenos',
];
const CORREOS_EJEMPLO = new Set([
  'name', 'nombre', 'tunombre', 'yourname', 'your', 'tu', 'su', 'email',
  'correo', 'mail', 'usuario', 'user', 'ejemplo', 'example', 'test', 'prueba',
  'xxx', 'abc', 'john', 'jane', 'juan', 'maria',
]);
const PAISES_LOCALES = new Map();
const CODIGOS_PAIS = new Set((
  'ad ae af ag ai al am ao aq ar as at au aw ax az ba bb bd be bf bg bh bi bj bl bm bn bo bq br bs bt bv bw by bz ' +
  'ca cc cd cf cg ch ci ck cl cm cn co cr cu cv cw cx cy cz de dj dk dm do dz ec ee eg eh er es et fi fj fk fm fo fr ' +
  'ga gb gd ge gf gg gh gi gl gm gn gp gq gr gs gt gu gw gy hk hm hn hr ht hu id ie il im in io iq ir is it je jm jo jp ' +
  'ke kg kh ki km kn kp kr kw ky kz la lb lc li lk lr ls lt lu lv ly ma mc md me mf mg mh mk ml mm mn mo mp mq mr ms mt ' +
  'mu mv mw mx my mz na nc ne nf ng ni nl no np nr nu nz om pa pe pf pg ph pk pl pm pn pr ps pt pw py qa re ro rs ru rw ' +
  'sa sb sc sd se sg sh si sj sk sl sm sn so sr ss st sv sx sy sz tc td tf tg th tj tk tl tm tn to tr tt tv tw tz ua ug ' +
  'um us uy uz va vc ve vg vi vn vu wf ws xk ye yt za zm zw'
).split(/\s+/));
const ALIASES_PAIS = [
  [['es', 'españa', 'espana', 'spain'], 'es'],
  [['uk', 'gb', 'reino unido', 'united kingdom', 'britain'], 'gb'],
  [['usa', 'us', 'estados unidos', 'united states'], 'us'],
  [['ecuador'], 'ec'], [['mexico', 'méxico'], 'mx'], [['peru', 'perú'], 'pe'],
  [['chile'], 'cl'], [['colombia'], 'co'], [['argentina'], 'ar'],
  [['brasil', 'brazil'], 'br'], [['portugal'], 'pt'],
  [['france', 'francia'], 'fr'], [['italia', 'italy'], 'it'],
  [['germany', 'alemania'], 'de'], [['latam', 'latinamerica', 'latinoamerica'], 'latam'],
  [['canada', 'canadá'], 'ca'], [['australia'], 'au'], [['india'], 'in'],
  [['netherlands', 'paisesbajos', 'paísesbajos', 'holland'], 'nl'],
  [['switzerland', 'suiza'], 'ch'], [['belgium', 'belgica', 'bélgica'], 'be'],
  [['austria'], 'at'], [['ireland', 'irlanda'], 'ie'], [['newzealand', 'nuevazelanda'], 'nz'],
  [['southafrica', 'sudafrica', 'sudáfrica'], 'za'], [['china'], 'cn'],
  [['japan', 'japon', 'japón'], 'jp'], [['poland', 'polonia'], 'pl'],
  [['sweden', 'suecia'], 'se'], [['norway', 'noruega'], 'no'],
  [['denmark', 'dinamarca'], 'dk'], [['finland', 'finlandia'], 'fi'],
  [['czechia', 'chequia'], 'cz'], [['greece', 'grecia'], 'gr'],
  [['romania', 'rumania'], 'ro'], [['ukraine', 'ucrania'], 'ua'],
  // Regiones: hr.middleeast@aecom.com salía en las ofertas de España (23 dic 2026).
  [['middleeast', 'mena', 'gcc'], 'oriente-medio'], [['apac', 'asiapacific'], 'asia-pacifico'],
];
for (const [aliases, code] of ALIASES_PAIS) {
  for (const alias of aliases) {
    const key = String(alias).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    PAISES_LOCALES.set(key.replace(/[\s_-]/g, ''), code);
  }
}
for (const code of CODIGOS_PAIS) {
  if (!PAISES_LOCALES.has(code)) PAISES_LOCALES.set(code, code);
}
const CORREOS_PROHIBIDOS = new Set([
  'dpo', 'privacidad', 'privacy', 'lopd', 'rgpd', 'gdpr', 'protecciondatos',
  'dataprotection', 'legal', 'abuse', 'webmaster', 'prensa', 'press', 'comunicacion',
  'marketing', 'compras', 'facturacion', 'billing', 'noreply', 'no-reply',
]);
const RUTAS_CONTACTO = [
  '/contacto', '/aviso-legal', '/politica-de-privacidad', '/trabaja-con-nosotros',
  '/empleo', '/contact', '/legal', '/impressum', '/careers',
];
const TERMINOS_CONTACTO = /contact|aviso[-\s]?legal|legal|privacidad|privacy|impressum|mentions[-\s]?legales|note[-\s]?legali|trabaja|empleo|careers|jobs|unete|rrhh|recursos[-\s]?humanos|seleccion/i;

const normalizar = (value) => String(value || '').normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '').toLowerCase();

function nombreNormalizado(value) {
  return normalizar(value)
    .replace(SUFIJOS, ' ')
    .replace(/\b(espana|spain|group|grupo)\b\s*$/i, '')
    .split(/[^a-z0-9]+/).filter(Boolean).join(' ');
}

function terminoWikidata(company) {
  return nombreNormalizado(company);
}

function esNombreDePortal(company) {
  const raw = normalizar(company).trim();
  if (!raw) return false;
  const compact = raw.replace(/\.com(\.br)?$/, '').replace(/[^a-z0-9]+/g, '');
  if (PORTALES.has(compact)) return true;
  return /(^banen\b|\bbanen$)/.test(raw.replace(/[^a-z0-9]+/g, ' ').trim());
}

function slugify(value) {
  return normalizar(value).replace(SUFIJOS, '').replace(/&/g, '-and-')
    .replace(/[^a-z0-9\s-]/g, '').replace(/\s+/g, '-').replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

function variantesNombre(company) {
  const cleaned = normalizar(company).replace(SUFIJOS, ' ').trim();
  const words = cleaned.split(/[^a-z0-9]+/).filter((word) => word.length > 1);
  const variants = [slugify(cleaned)];
  if (words.length > 2) variants.push(slugify(words.slice(0, 2).join(' ')));
  if (words.length > 1) variants.push(slugify(words[0]));
  if (words.length > 2) variants.push(slugify(words[words.length - 1]));
  return [...new Set(variants.filter((part) => part.length > 1))];
}

function dominiosPosibles(company, country) {
  const countryKey = String(country || '').toLowerCase();
  const tlds = [...new Set([
    ...(TLD_DEL_PAIS[countryKey] || (/^[a-z]{2}$/.test(countryKey) ? [countryKey] : [])),
    'com', 'net', 'org', 'eu',
  ])];
  const out = [];
  for (const variant of variantesNombre(company)) {
    for (const tld of tlds) out.push(`${variant}.${tld}`);
  }
  return [...new Set(out)];
}

function extractDomainFromName(company) {
  const match = String(company || '').match(/(?:^|\s)([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?:$|\s)/i);
  return match ? match[1].toLowerCase().replace(/^www\./, '') : null;
}

function slugBase(domain) {
  return String(domain || '').toLowerCase().replace(/^www\./, '').split('.')[0] || '';
}

function domainOk(domain, company) {
  const base = slugBase(domain);
  if (base.length < 3 || GENERIC_BASES.has(base)) return false;
  const normalizedBase = normalizar(base).replace(/[^a-z0-9]+/g, '');
  const terms = nombreNormalizado(company).split(' ').filter((word) => word.length > 1);
  return terms.some((word) => !GENERIC_BASES.has(word) &&
    normalizedBase.includes(word.replace(/[^a-z0-9]/g, '')));
}

async function dnsExiste(domain, resolver = dns, deadline = Date.now() + 3500) {
  const remaining = Math.max(1, Math.min(3500, deadline - Date.now()));
  try {
    const records = await conLimite(resolver.resolveMx(domain).then((value) => value && value.length > 0), remaining);
    if (records) return true;
  } catch {}
  try {
    return await conLimite(resolver.lookup(domain).then(Boolean),
      Math.max(1, Math.min(3500, deadline - Date.now())));
  } catch {
    return false;
  }
}

async function conLimite(promise, timeout) {
  let timer;
  try {
    return await Promise.race([
      promise,
      new Promise((resolve) => { timer = setTimeout(() => resolve(false), timeout); }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

async function dominiosAdivinados(company, country, resolver = dns, deadline = Date.now() + MAX_DURACION_MS) {
  const direct = extractDomainFromName(company);
  const candidates = [...new Set([...(direct ? [direct] : []), ...dominiosPosibles(company, country)])];
  const found = [];
  for (const domain of candidates) {
    if (Date.now() >= deadline) break;
    if (domainOk(domain, company) && await dnsExiste(domain, resolver, deadline)) found.push(domain);
  }
  return found;
}

function decodeEntities(value) {
  return String(value || '').replace(/&(?:#(\d+)|#x([0-9a-f]+)|commat|period|amp|lt|gt|quot|apos);?/gi,
    (entity, decimal, hex) => {
      if (decimal) return String.fromCodePoint(Number(decimal));
      if (hex) return String.fromCodePoint(parseInt(hex, 16));
      const named = entity.toLowerCase().replace(/[;&]/g, '');
      return ({ commat: '@', period: '.', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[named] || entity;
    });
}

function decodeCloudflareEmail(encoded) {
  const hex = String(encoded || '').trim();
  if (!/^(?:[a-f0-9]{2})+$/i.test(hex) || hex.length < 4) return '';
  const key = parseInt(hex.slice(0, 2), 16);
  const bytes = [];
  for (let i = 2; i < hex.length; i += 2) bytes.push(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return Buffer.from(bytes).toString('utf8');
}

function emailsEnHtml(html) {
  const source = decodeEntities(html);
  const set = new Set();
  const candidates = [source];
  for (const match of source.matchAll(/data-cfemail\s*=\s*["']([a-f0-9]+)["']/gi)) {
    candidates.push(decodeCloudflareEmail(match[1]));
  }
  for (const match of source.matchAll(/\/cdn-cgi\/l\/email-protection#([a-f0-9]+)/gi)) {
    candidates.push(decodeCloudflareEmail(match[1]));
  }
  const expanded = candidates.join('\n')
    .replace(/([a-z0-9._%+-]+)\s*(?:\[at\]|\(at\)|&#64;|\bat\b)\s*([a-z0-9.-]+\.[a-z]{2,})/gi, '$1@$2');
  for (const match of expanded.matchAll(/[a-z0-9][a-z0-9._%+-]{0,63}@[a-z0-9][a-z0-9.-]*\.[a-z]{2,}/gi)) {
    const email = match[0].toLowerCase().replace(/[.,;:]+$/, '');
    if (email.length <= 80 && !/example|domain|test|localhost|sentry|noreply|no.reply/i.test(email)) {
      set.add(email);
    }
  }
  return [...set];
}

function localPart(email) {
  return String(email || '').toLowerCase().split('@')[0] || '';
}

function paisCanonico(country) {
  const normalized = normalizar(country).replace(/[\s_-]/g, '');
  if (normalized === 'uk') return 'gb';
  if (normalized === 'usa') return 'us';
  return PAISES_LOCALES.get(normalized) || normalized;
}

function correoDeEjemplo(local) {
  const normalized = normalizar(local);
  if (CORREOS_EJEMPLO.has(normalized)) return true;
  return normalized.split(/[._+-]+/).some((part) => CORREOS_EJEMPLO.has(part));
}

function correoNombraOtroPais(local, country) {
  const offerCountry = paisCanonico(country);
  const tokens = normalizar(local).split(/[._+-]+/).filter(Boolean);
  return tokens.some((token, index) => {
    const target = PAISES_LOCALES.get(token);
    return target && target !== offerCountry && (index > 0 || !CODIGOS_PAIS.has(token));
  });
}

// La raíz tiene que ser una palabra entera: la primera de la parte local
// (rrhh.madrid, empleo-bcn, info2) o la parte local entera sin separadores
// (recursos.humanos). Con «empieza por», hrodriguez@ y cvazquez@ (correos de
// personas) pasaban por «hr» y «cv» (revisión del 20 dic 2026).
function raizPermitida(local) {
  const normalized = normalizar(local);
  const primera = normalized.split(/[^a-z]+/).filter(Boolean)[0] || '';
  const compact = normalized.replace(/[^a-z]/g, '');
  return RAICES_CORREO_PERMITIDAS.some((root) => primera === root || compact === root);
}

function correoProhibido(email) {
  const local = localPart(email);
  const tokens = local.split(/[._+-]+/);
  return tokens.some((token) => CORREOS_PROHIBIDOS.has(token)) ||
    /^(?:dpo|privacy|privacidad|legal|webmaster|abuse|press|prensa|marketing|billing|facturacion|noreply|no-reply)(?:[._+-]|$)/i.test(local);
}

function dominioDelCorreoValido(email, domain) {
  const emailDomain = String(email || '').toLowerCase().split('@')[1] || '';
  const root = String(domain || '').toLowerCase().replace(/^www\./, '');
  if (!emailDomain || !root) return false;
  if (emailDomain === root || emailDomain.endsWith(`.${root}`)) return true;
  const parts = emailDomain.split('.');
  return slugBase(emailDomain) === slugBase(root) &&
    (parts.length === 2 || (parts.length === 3 &&
      /^(co|com|org|net|ac|gov|edu|or|ne)$/.test(parts[1]) && parts[2].length === 2));
}

// Un buzón en otro idioma es de la oficina de otro país: recrutement@ en una oferta de España.
const IDIOMA_DEL_BUZON = { recrutement: ['fr'], accueil: ['fr'], bonjour: ['fr'], karriere: ['de', 'no', 'nb', 'da'], bewerbung: ['de'], kontakt: ['de', 'pl', 'cs', 'sv', 'no', 'nb', 'da'], lavoro: ['it'] };
function buzonEnOtroIdioma(local, country) {
  const suyos = country === 'ca' ? ['en', 'fr'] : IDIOMAS_PAIS[String(country || '').toLowerCase()];
  return !!suyos && normalizar(local).split(/[^a-z]+/).some((t) => IDIOMA_DEL_BUZON[t] && !IDIOMA_DEL_BUZON[t].some((l) => suyos.includes(l)));
}

/** ¿Es un buzón de personal o de contacto general, y no de otro país? (también correos-enviables.js) */
function buzonParaCv(email, country) {
  return !correoProhibido(email) &&
    !correoDeEjemplo(localPart(email)) &&
    raizPermitida(localPart(email)) &&
    !correoNombraOtroPais(localPart(email), country) &&
    !buzonEnOtroIdioma(localPart(email), country);
}

function elegirCorreo(emails, domain, country) {
  const own = [...new Set(emails)].filter((email) =>
    buzonParaCv(email, country) && dominioDelCorreoValido(email, domain));
  own.sort((left, right) => {
    const rank = (email) => {
      const local = normalizar(localPart(email)).replace(/[^a-z]/g, '');
      const index = PRIORIDAD_CORREO.findIndex((word) => local.startsWith(word));
      return index < 0 ? PRIORIDAD_CORREO.length : index;
    };
    return rank(left) - rank(right);
  });
  return own[0] || null;
}

function etiquetaYMeta(html) {
  const title = (html.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '';
  const og = [...html.matchAll(/<meta\b[^>]*(?:property|name)\s*=\s*["']og:site_name["'][^>]*>/gi)]
    .map((match) => (match[0].match(/\bcontent\s*=\s*["']([^"']*)/i) || [])[1] || '');
  const lang = (html.match(/<html\b[^>]*\blang\s*=\s*["']([^"']+)/i) || [])[1] || '';
  return { title: decodeEntities(title), og: og.map(decodeEntities), lang: lang.toLowerCase().split(/[-_]/)[0] };
}

function palabrasDistintivas(company) {
  return nombreNormalizado(company).split(' ').filter((word) =>
    word.length >= 3 && !GENERIC_BASES.has(word));
}

function webNombraEmpresa(html, domain, company) {
  const { title, og } = etiquetaYMeta(html);
  const fields = [title, ...og, slugBase(domain)].map((field) => normalizar(field));
  const terms = palabrasDistintivas(company);
  return terms.length > 0 && terms.every((term) =>
    fields.some((field) => field.includes(term)));
}

function dominioDelPais(domain, country) {
  const key = String(country || '').toLowerCase();
  const parts = domain.toLowerCase().split('.');
  const tld = parts.slice(-2).join('.');
  const finalTld = parts[parts.length - 1];
  const countryTlds = TLD_DEL_PAIS[key] || (/^[a-z]{2}$/.test(key) ? [key] : []);
  return countryTlds.includes(tld) || countryTlds.includes(finalTld);
}

function webCubrePais(html, domain, country) {
  const key = String(country || '').toLowerCase();
  if (dominioDelPais(domain, key)) return true;
  const { lang } = etiquetaYMeta(html);
  if ((IDIOMAS_PAIS[key] || []).includes(lang)) return true;
  const names = NOMBRES_PAIS[key] || [];
  const visible = normalizar(html.replace(/<script\b[\s\S]*?<\/script>|<style\b[\s\S]*?<\/style>/gi, ' '));
  return names.some((name) => visible.includes(normalizar(name)));
}

function verificarWeb(html, domain, company, country, source, needsCountryCheck = false) {
  if (!html || !webNombraEmpresa(html, domain, company)) return false;
  if (source === 'adivinada' || needsCountryCheck) return webCubrePais(html, domain, country);
  return true;
}

function wikidataCoincide(searchJson, entitiesJson, company) {
  const expected = nombreNormalizado(company);
  const matches = [];
  const propiedadesOrganizacion = [
    'P452', 'P1128', 'P159', 'P749', 'P1454', 'P414', 'P112', 'P169', 'P355', 'P127',
  ];
  const tiposOrganizacion = new Set([
    'Q4830453', 'Q6881511', 'Q783794', 'Q891723', 'Q43229', 'Q16917',
    'Q3918', 'Q327333', 'Q2659904', 'Q163740', 'Q1664720', 'Q2085381',
  ]);
  const tieneClaims = (claims, propiedad) => Array.isArray(claims?.[propiedad]) && claims[propiedad].length > 0;
  const valorClaims = (claims, propiedad) => (claims?.[propiedad] || [])
    .map((claim) => claim.mainsnak?.datavalue?.value?.id)
    .filter(Boolean);
  for (const result of searchJson?.search || []) {
    const entity = entitiesJson?.entities?.[result.id];
    if (!entity) continue;
    const claims = entity.claims || {};
    if (tieneClaims(claims, 'P1082')) continue;
    const tipos = valorClaims(claims, 'P31');
    if (tipos.includes('Q5')) continue;
    const esOrganizacion = propiedadesOrganizacion.some((property) => tieneClaims(claims, property)) ||
      tipos.some((type) => tiposOrganizacion.has(type));
    if (!esOrganizacion) continue;
    const names = [
      ...Object.values(entity.labels || {}).map((item) => item.value),
      ...Object.values(entity.aliases || {}).flatMap((items) => items.map((item) => item.value)),
    ];
    if (names.some((name) => nombreNormalizado(name) === expected)) {
      const urls = claims.P856 || [];
      const website = urls.map((claim) => claim.mainsnak?.datavalue?.value)
        .find((value) => typeof value === 'string' && /^https?:\/\//i.test(value));
      if (!website) continue;
      const countryId = claims.P17?.[0]?.mainsnak?.datavalue?.value?.id || '';
      matches.push({ website, country: WIKIDATA_PAIS[countryId] || null, countryId });
    }
  }
  const distinctWebsites = new Set(matches.map((match) => {
    try { return new URL(match.website).hostname.toLowerCase().replace(/^www\./, ''); }
    catch { return match.website.toLowerCase(); }
  }));
  return distinctWebsites.size > 1 ? [] : matches;
}

function needsCountryCheck(wikidataCountry, offerCountry) {
  return Boolean(wikidataCountry && String(wikidataCountry).toLowerCase() !==
    String(offerCountry || '').toLowerCase());
}

function parseLinks(html, baseUrl) {
  const links = [];
  const baseHost = new URL(baseUrl).hostname.toLowerCase().replace(/^www\./, '');
  for (const match of html.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = (match[1].match(/\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i) || []);
    const rawHref = href[1] || href[2] || href[3] || '';
    const label = decodeEntities(match[2].replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (!rawHref || !TERMINOS_CONTACTO.test(`${label} ${rawHref}`)) continue;
    try {
      const url = new URL(decodeEntities(rawHref), baseUrl);
      const host = url.hostname.toLowerCase().replace(/^www\./, '');
      if (url.protocol === 'https:' && (host === baseHost || host.endsWith(`.${baseHost}`))) {
        links.push(url.href);
      }
    } catch {}
  }
  return [...new Set(links)];
}

function robotsDisallowRules(robots) {
  const lines = String(robots || '').split(/\r?\n/);
  let applies = false;
  const rules = [];
  for (const line of lines) {
    const cleaned = line.replace(/#.*/, '').trim();
    const match = cleaned.match(/^(user-agent|disallow)\s*:\s*(.*)$/i);
    if (!match) continue;
    if (match[1].toLowerCase() === 'user-agent') {
      applies = match[2].trim() === '*';
    } else if (applies && match[2].trim()) {
      rules.push(match[2].trim());
    }
  }
  return rules;
}

function robotsImpide(pathname, rules) {
  return rules.some((prefix) => pathname.startsWith(prefix));
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function crearClienteHttp(options = {}) {
  const fetchImpl = options.fetchImpl || globalThis.fetch;
  const sleep = options.sleep || wait;
  const clock = options.clock || Date.now;
  const tails = new Map();
  const lastRequest = new Map();

  async function peticion(url, state, config = {}) {
    let target;
    try {
      target = new URL(url);
      if (target.protocol !== 'https:') return { status: 0, text: '', url: target.href, headers: null };
    } catch {
      return { status: 0, text: '', url: String(url), headers: null };
    }
    if (state.httpCount >= MAX_HTTP_POR_EMPRESA) return { status: 0, text: '', url: target.href, headers: null };
    state.httpCount += 1;
    const host = target.hostname.toLowerCase();
    const previous = tails.get(host) || Promise.resolve();
    let release;
    const lock = new Promise((resolve) => { release = resolve; });
    tails.set(host, previous.then(() => lock));
    await previous;
    try {
      const interval = host === 'www.wikidata.org' || host === 'wikidata.org' ? 1000 : 300;
      const remaining = interval - (clock() - (lastRequest.get(host) || 0));
      if (lastRequest.has(host) && remaining > 0) await sleep(remaining);
      const timeout = Math.min(config.timeoutMs || 8000, Math.max(1, state.deadline - clock()));
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeout);
      try {
        const headers = { 'User-Agent': config.userAgent || 'BuscayCurraBot/1.0 (https://buscaycurra.es)', Accept: 'text/html,application/json;q=0.9,*/*;q=0.5' };
        const response = await fetchImpl(target.href, { method: 'GET', redirect: 'manual', headers, signal: controller.signal });
        lastRequest.set(host, clock());
        const text = config.readBody === false ? '' : await leerCuerpoLimitado(response, config.maxBytes || MAX_BYTES);
        return { status: response.status, text, url: target.href, headers: response.headers };
      } catch {
        lastRequest.set(host, clock());
        return { status: 0, text: '', url: target.href, headers: null };
      } finally {
        clearTimeout(timer);
      }
    } finally {
      release();
    }
  }

  async function obtener(url, state, config = {}) {
    let target = url;
    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      const response = await peticion(target, state, config);
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      const location = response.headers?.get?.('location');
      if (!location || redirects === MAX_REDIRECTS) return { ...response, status: 0, text: '' };
      try {
        target = new URL(location, target).href;
        if (!target.startsWith('https://')) return { ...response, status: 0, text: '' };
      } catch {
        return { ...response, status: 0, text: '' };
      }
    }
    return { status: 0, text: '', url: target, headers: null };
  }

  return { obtener };
}

async function leerCuerpoLimitado(response, maxBytes) {
  if (!response.body?.getReader) {
    const text = await response.text();
    return Buffer.from(text).subarray(0, maxBytes).toString('utf8');
  }
  const reader = response.body.getReader();
  const chunks = [];
  let length = 0;
  while (length < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    const chunk = Buffer.from(value).subarray(0, maxBytes - length);
    chunks.push(chunk);
    length += chunk.length;
    if (chunk.length < value.length) {
      await reader.cancel();
      break;
    }
  }
  return Buffer.concat(chunks).toString('utf8');
}

async function cargarWikidata(company, country, client, state) {
  const search = new URL('https://www.wikidata.org/w/api.php');
  search.search = new URLSearchParams({
    action: 'wbsearchentities', search: terminoWikidata(company), language: 'es',
    uselang: 'es', type: 'item', limit: '5', format: 'json',
  }).toString();
  const searchResponse = await client.obtener(search.href, state, {
    userAgent: USER_AGENT_WIKIDATA, maxBytes: MAX_BYTES,
  });
  if (searchResponse.status !== 200) return [];
  let searchJson;
  try { searchJson = JSON.parse(searchResponse.text); } catch { return []; }
  const ids = [...new Set((searchJson.search || []).map((item) => item.id).filter(Boolean))];
  if (!ids.length) return [];
  const entitiesUrl = new URL('https://www.wikidata.org/w/api.php');
  entitiesUrl.search = new URLSearchParams({
    action: 'wbgetentities', ids: ids.join('|'), props: 'claims|labels|aliases',
    languages: 'es|en', format: 'json',
  }).toString();
  const entityResponse = await client.obtener(entitiesUrl.href, state, {
    userAgent: USER_AGENT_WIKIDATA, maxBytes: MAX_BYTES,
  });
  if (entityResponse.status !== 200) return [];
  try {
    return wikidataCoincide(searchJson, JSON.parse(entityResponse.text), company)
      .map((entry) => ({
        ...entry,
        domain: new URL(entry.website).hostname.toLowerCase().replace(/^www\./, ''),
        needsCountryCheck: needsCountryCheck(entry.country, country) || (!entry.country && Boolean(entry.countryId)),
      }));
  } catch {
    return [];
  }
}

async function verificarDominio(domain, company, country, source, countryCheck, client, state) {
  const response = await client.obtener(`https://${domain}/`, state);
  if (response.status < 200 || response.status >= 400) return null;
  if (!verificarWeb(response.text, domain, company, country, source, countryCheck)) return null;
  return { domain, html: response.text, homepageUrl: response.url };
}

async function robotsPara(site, client, state) {
  const url = new URL('/robots.txt', site.homepageUrl);
  const response = await client.obtener(url.href, state, { maxBytes: 64 * 1024 });
  if (response.status >= 500 || response.status === 0) {
    throw new Error('No se pudo consultar robots.txt; se omiten las páginas de contacto');
  }
  return robotsDisallowRules(response.status >= 200 && response.status < 300 ? response.text : '');
}

async function buscarCorreo(site, company, country, client, state, credibilityFn) {
  const robots = await robotsPara(site, client, state);
  const { origin } = new URL(site.homepageUrl);
  const tried = new Set([new URL(site.homepageUrl).href]);
  const pages = [site.homepageUrl];
  const linked = parseLinks(site.html, site.homepageUrl);
  const candidates = linked.length ? linked : RUTAS_CONTACTO.map((path) => new URL(path, origin).href);
  for (const href of candidates) {
    if (pages.length >= MAX_PAGINAS) break;
    try {
      const url = new URL(href);
      const siteHost = new URL(site.homepageUrl).hostname.toLowerCase();
      const host = url.hostname.toLowerCase();
      const roots = [siteHost, site.domain.toLowerCase()];
      if (!roots.some((root) => host === root || host.endsWith(`.${root}`))) continue;
      if (url.protocol !== 'https:' || robotsImpide(url.pathname, robots)) continue;
      if (tried.has(url.href)) continue;
      tried.add(url.href);
      pages.push(url.href);
    } catch {}
  }
  const emailLists = [emailsEnHtml(site.html)];
  for (const page of pages.slice(1)) {
    if (state.httpCount >= MAX_HTTP_POR_EMPRESA) break;
    const response = await client.obtener(page, state);
    if (response.status >= 200 && response.status < 400) emailLists.push(emailsEnHtml(response.text));
  }
  const chosen = elegirCorreo(emailLists.flat(), site.domain, country);
  if (!chosen) return { email: null, rejected: 0 };
  if (!credibilityFn(chosen, company, country, null)) {
    return { email: null, rejected: 1 };
  }
  return { email: chosen, rejected: 0 };
}

async function rastrearEmpresa(company, country, options = {}) {
  if (typeof options.credibilityFn !== 'function') {
    throw new Error('Se requiere correoCreibleParaOferta para validar el correo antes de guardarlo');
  }
  const started = (options.clock || Date.now)();
  const state = { httpCount: 0, deadline: options.deadline || started + MAX_DURACION_MS };
  const client = options.client || crearClienteHttp(options);
  const resolver = options.resolver || dns;
  let rejected = 0;
  let site = null;
  let source = null;
  try {
    for (const domain of options.dominioConocido ? [options.dominioConocido, `www.${options.dominioConocido}`] : []) {
      const verified = await verificarDominio(domain, company, country, 'adivinada', true, client, state);
      if (verified) { site = { ...verified, domain: options.dominioConocido }; source = 'conocida'; break; }
    }
    const wiki = site ? [] : await cargarWikidata(company, country, client, state);
    for (const candidate of wiki) {
      const verified = await verificarDominio(candidate.domain, company, country, 'wikidata',
        candidate.needsCountryCheck, client, state);
      if (verified) { site = { ...verified, deOtroPais: candidate.needsCountryCheck }; source = 'wikidata'; break; }
      rejected += 1;
    }
    if (!site) {
      const guesses = await dominiosAdivinados(company, country, resolver, state.deadline);
      for (const domain of guesses) {
        if (state.httpCount >= MAX_HTTP_POR_EMPRESA) break;
        const verified = await verificarDominio(domain, company, country, 'adivinada', true, client, state);
        if (verified) { site = verified; source = 'adivinada'; break; }
        rejected += 1;
      }
    }
    if (!site) {
      return { resultado: rejected ? 'web_no_es_suya' : 'sin_web', fuente: null, dominio: null, email: null, rechazadas: rejected, peticiones: state.httpCount };
    }
    const { email: hallado, rejected: emailRejected } = await buscarCorreo(
      site, company, country, client, state, options.credibilityFn,
    );
    // MULTINACIONAL DE FUERA (revisión del 20 dic 2026). Si Wikidata dice que la
    // empresa es de otro país y el correo no es de un dominio del país de la
    // oferta, es su buzón global o el de otra filial: Milliman dio
    // contact@milliman.com y TK Elevator info.tkehr@tkelevator.com (Croacia) para
    // ofertas de España. Mejor ninguno que uno equivocado.
    const global = Boolean(hallado && site.deOtroPais &&
      !dominioDelPais(String(hallado).split('@')[1] || '', country));
    const email = global ? null : hallado;
    return {
      resultado: email ? 'correo' : 'sin_correo', fuente: source, dominio: site.domain,
      email, rechazadas: rejected + emailRejected, peticiones: state.httpCount,
      detalle: global ? `${hallado} es el buzón global de una empresa de otro país`
        : emailRejected ? 'correo descartado por correoCreibleParaOferta' : undefined,
    };
  } catch (error) {
    return {
      resultado: 'error', fuente: source, dominio: site?.domain || null, email: null,
      rechazadas: rejected, peticiones: state.httpCount, detalle: error.message,
    };
  }
}

function sqlSeleccionEmpresas() {
  const portalNames = [...PORTALES].map((name) => `'${name}'`).join(', ');
  const placeholders = RELLENO.map((name) => `'${name.replace(/'/g, "''")}'`).join(', ');
  return `
    WITH empresas AS (
      SELECT j.company AS empresa, lower(j.country) AS pais, count(*)::int AS ofertas
      FROM "JobListing" j
      WHERE j.company IS NOT NULL AND trim(j.company) <> ''
        AND j.country IS NOT NULL AND trim(j.country) <> ''
        AND j."isActive" = true
        AND (j."expiresAt" > now() OR j."expiresAt" IS NULL)
        AND j."createdAt" >= now() - interval '3 days'
        AND COALESCE(j."contactEmail", '') = ''
        AND lower(trim(j.company)) NOT IN (${placeholders})
        AND regexp_replace(regexp_replace(translate(lower(trim(j.company)), 'áéíóúüñ', 'aeiouun'), '[.]com([.]br)?$', ''), '[^a-z0-9]+', '', 'g')
            NOT IN (${portalNames})
        AND regexp_replace(lower(trim(j.company)), '[^a-z0-9]+', ' ', 'g') !~ '(^banen( |$)| banen$)'
        AND NOT EXISTS (
          SELECT 1 FROM empresa_rastreo r
          WHERE r.empresa = j.company AND r.pais = lower(j.country)
            AND r.intentado_en > now() - interval '14 days'
        )
      GROUP BY j.company, lower(j.country)
    )
    SELECT COALESCE(json_agg(row_to_json(e) ORDER BY (e.pais = 'es') DESC, e.ofertas DESC), '[]'::json)
    FROM (
      SELECT empresa, pais, ofertas FROM empresas
      ORDER BY (pais = 'es') DESC, ofertas DESC
      LIMIT :'limite'::int
      OFFSET :'saltar'::int
    ) e;
  `;
}

/**
 * Las de España con un correo al que no se puede escribir y ningún otro que valga, de
 * más a menos ofertas. Sale de correo_estado, que ya lleva la cuenta: recorriendo las
 * ofertas tardaba 120 s y así menos de uno. El nombre viene en minúsculas.
 * Un correo que solo vale en el anuncio que lo lleva escrito (solo_su_oferta) no cuenta
 * como que ya tienen uno: a las demás ofertas de la empresa no les sirve.
 */
function sqlSeleccionConocidas() {
  return `
    SELECT COALESCE(json_agg(row_to_json(e)), '[]'::json) FROM (
      SELECT ce.empresa, 'es' AS pais, sum(ce.ofertas)::int AS ofertas,
             min(split_part(ce.email, '@', 2)) FILTER (WHERE ce.motivo <> 'no_creible') AS dominio,
             min(ce.email) AS anterior
        FROM correo_estado ce
       WHERE ce.pais = 'es' AND (NOT ce.enviable OR ce.motivo = 'solo_su_oferta') AND trim(ce.empresa) <> ''
         AND NOT EXISTS (SELECT 1 FROM correo_estado b WHERE b.empresa = ce.empresa AND b.pais = 'es' AND b.enviable AND b.motivo <> 'solo_su_oferta')
         AND NOT EXISTS (SELECT 1 FROM empresa_rastreo r WHERE r.empresa = ce.empresa AND r.pais = 'es'
                            AND r.intentado_en > now() - interval '30 days')
       GROUP BY ce.empresa ORDER BY 3 DESC, 1
       LIMIT :'limite'::int OFFSET :'saltar'::int
    ) e;
  `;
}

function crearTablaSql() {
  return `
    CREATE TABLE IF NOT EXISTS empresa_rastreo (
      empresa text,
      pais text,
      intentado_en timestamptz not null default now(),
      resultado text,
      fuente text,
      dominio text,
      email text,
      PRIMARY KEY (empresa, pais)
    );
    ALTER TABLE empresa_rastreo ADD COLUMN IF NOT EXISTS email_anterior text;
  `;
}

function sqlGuardarResultado(sustituir = false) {
  return `
    UPDATE "JobListing"
       SET "contactEmail" = :'email',
           "contactEmailConfianza" = 'media'
     WHERE ${sustituir
    // En minúsculas: ILIKE usa el índice de trigramas; el lower() descarta lo que no sea igual.
    ? `company ILIKE replace(replace(replace(:'empresa', '\\', '\\\\'), '%', '\\%'), '_', '\\_') AND lower(company) = :'empresa'`
    : "company = :'empresa'"}
       AND lower(country) = :'pais'
       AND (COALESCE("contactEmail",'') = ''${sustituir ? ` OR "contactEmailConfianza" IS DISTINCT FROM 'alta'` : ''});
    INSERT INTO correo_por_empresa (empresa, pais, email)
    VALUES (lower(:'empresa'), :'pais', :'email')
    ON CONFLICT (empresa, pais) DO ${sustituir ? 'UPDATE SET email = EXCLUDED.email' : 'NOTHING'};
    INSERT INTO empresa_rastreo (empresa, pais, intentado_en, resultado, fuente, dominio, email, email_anterior)
    VALUES (:'empresa', :'pais', now(), :'resultado', :'fuente', :'dominio', :'email', NULLIF(:'anterior',''))
    ON CONFLICT (empresa, pais) DO UPDATE
      SET intentado_en = now(), resultado = EXCLUDED.resultado, fuente = EXCLUDED.fuente,
          dominio = EXCLUDED.dominio, email = EXCLUDED.email, email_anterior = EXCLUDED.email_anterior;
    INSERT INTO correo_estado (empresa, pais, email, enviable, motivo)
    VALUES (lower(:'empresa'), :'pais', lower(:'email'), true, 'web')
    ON CONFLICT (empresa, pais, email) DO UPDATE SET enviable = true, motivo = 'web', actualizado_en = now();
  `;
}

function sqlGuardarIntento() {
  return `
    INSERT INTO empresa_rastreo (empresa, pais, intentado_en, resultado, fuente, dominio, email)
    VALUES (:'empresa', :'pais', now(), :'resultado', :'fuente', :'dominio', :'email')
    ON CONFLICT (empresa, pais) DO UPDATE
      SET intentado_en = now(), resultado = EXCLUDED.resultado, fuente = EXCLUDED.fuente,
          dominio = EXCLUDED.dominio, email = EXCLUDED.email;
  `;
}

function psql(sql, variables = {}, timeoutMs = TIMEOUT_GUARDADO_MS, run = execFileSync) {
  const args = ['exec', '-i', 'buscaycurra-db', 'psql', '-U', 'buscaycurra', '-d', 'buscaycurra',
    '-tA', '-v', 'ON_ERROR_STOP=1'];
  for (const [key, value] of Object.entries(variables)) args.push('-v', `${key}=${value ?? ''}`);
  return run('docker', args, {
    input: sql, encoding: 'utf8', timeout: timeoutMs,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
}

function argumentoLimite(args) {
  const raw = /^\d+$/.test(args[0] || '') ? Number(args[0]) : 50;
  return Number.isSafeInteger(raw) && raw > 0 ? raw : 50;
}

function argumentoSaltar(args) {
  const flag = args.find((arg) => /^--saltar=/.test(arg));
  if (!flag) return 0;
  const raw = flag.slice('--saltar='.length);
  if (!/^\d+$/.test(raw)) return 0;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : 0;
}

async function ejecutar(args = process.argv.slice(2), dependencies = {}) {
  const prueba = args.includes('--prueba');
  const conocidas = args.includes('--conocidas');
  const limit = argumentoLimite(args);
  const offset = argumentoSaltar(args);
  const runPsql = dependencies.psql || psql;
  const rastrear = dependencies.rastrearEmpresa || rastrearEmpresa;
  const start = Date.now();
  const deadline = start + MAX_DURACION_MS;
  if (dependencies.createTable !== false) runPsql(crearTablaSql(), {}, TIMEOUT_GUARDADO_MS);
  const selectionStart = Date.now();
  const output = runPsql(conocidas ? sqlSeleccionConocidas() : sqlSeleccionEmpresas(), { limite: limit, saltar: offset }, TIMEOUT_SELECCION_MS);
  console.log(`Selección de empresas: ${((Date.now() - selectionStart) / 1000).toFixed(1)}s`);
  const companies = JSON.parse(output.trim() || '[]');
  const client = dependencies.client || crearClienteHttp(dependencies);
  const queue = companies.filter((item) =>
    !esNombreDePortal(item.empresa) && !RELLENO.includes(String(item.empresa || '').trim().toLowerCase()));
  const stats = { encontradas: 0, conocida: 0, wikidata: 0, adivinada: 0, rechazadas: 0, total: queue.length };
  let next = 0;
  async function worker() {
    while (next < queue.length && Date.now() - start < MAX_DURACION_MS) {
      const item = queue[next++];
      const begin = Date.now();
      const credibilityFn = dependencies.credibilityFn || cargarComprobador();
      const result = await rastrear(item.empresa, item.pais, {
        ...dependencies, client, credibilityFn, deadline, dominioConocido: item.dominio || undefined,
      });
      stats.rechazadas += result.rechazadas;
      if (result.resultado === 'correo') {
        stats.encontradas += 1;
        stats[result.fuente] += 1;
      }
      let saveError = '';
      if (!prueba && Date.now() < deadline) {
        const values = {
          empresa: item.empresa, pais: item.pais, resultado: result.resultado,
          fuente: result.fuente, dominio: result.dominio, email: result.email || '', anterior: item.anterior || '',
        };
        try {
          runPsql(result.resultado === 'correo' ? sqlGuardarResultado(conocidas) : sqlGuardarIntento(),
            values, Math.min(TIMEOUT_GUARDADO_MS, Math.max(1, deadline - Date.now())));
        } catch (error) {
          saveError = `; error al guardar: ${error.message}`;
        }
      }
      const duration = ((Date.now() - begin) / 1000).toFixed(1);
      const why = Date.now() >= deadline ? 'tiempo agotado'
        : result.resultado === 'correo'
        ? `guardaría ${result.email} (${result.fuente}, ${result.dominio})`
        : `${result.resultado}${result.detalle ? `: ${result.detalle}` : ''}`;
      console.log(`${item.empresa} (${item.pais}): ${why} — ${duration}s${prueba ? ' [prueba, sin guardar]' : ''}${saveError}`);
    }
  }
  await Promise.all(Array.from({ length: Math.min(4, queue.length) }, () => worker()));
  console.log(`Resumen${conocidas ? ' (conocidas)' : ''}: ${stats.encontradas} correos; de su dominio ${stats.conocida}; Wikidata ${stats.wikidata}; adivinadas ${stats.adivinada}; rechazadas ${stats.rechazadas}; ${((Date.now() - start) / 1000).toFixed(1)}s`);
  return stats;
}

function cargarComprobador() {
  const modulePath = process.env.CORREO_OFERTA_CJS || '/root/correo-oferta.cjs';
  const checker = require(modulePath).correoCreibleParaOferta;
  if (typeof checker !== 'function') throw new Error(`No existe correoCreibleParaOferta en ${modulePath}`);
  return checker;
}

if (require.main === module) {
  ejecutar().catch((error) => {
    console.error(`Error del rastreador: ${error.message}`);
    process.exitCode = 1;
  });
}

module.exports = {
  buzonParaCv,
  MAX_HTTP_POR_EMPRESA,
  MAX_PAGINAS,
  MAX_DURACION_MS,
  TIMEOUT_SELECCION_MS,
  TIMEOUT_GUARDADO_MS,
  argumentoLimite,
  argumentoSaltar,
  crearClienteHttp,
  crearTablaSql,
  decodeCloudflareEmail,
  domainOk,
  dominiosAdivinados,
  dominiosPosibles,
  elegirCorreo,
  emailsEnHtml,
  esNombreDePortal,
  nombreNormalizado,
  parseLinks,
  psql,
  robotsDisallowRules,
  robotsImpide,
  rastrearEmpresa,
  ejecutar,
  sqlGuardarResultado,
  sqlSeleccionConocidas,
  sqlSeleccionEmpresas,
  terminoWikidata,
  verificarWeb,
  webCubrePais,
  webNombraEmpresa,
  wikidataCoincide,
};
