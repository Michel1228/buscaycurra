import { createRequire } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';

const require = createRequire(import.meta.url);
const crawler = require('./rastreador-empresas.js');
const sinEsperas = async () => {};
const response = (html, status = 200, headers = {}) => new Response(html, { status, headers });

test('rechaza GMV Construction para la oferta española de Gmv Group', () => {
  const html = '<html lang="en"><title>home - GMV Construction Company</title></html>';
  assert.equal(crawler.verificarWeb(html, 'gmv-group.org', 'Gmv Group', 'es', 'adivinada', true), false);
});

test('encuentra el correo de Abansol en su portada', async () => {
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    if (parsed.hostname === 'www.wikidata.org' && parsed.searchParams.get('action') === 'wbsearchentities') {
      return response(JSON.stringify({ search: [{ id: 'Q123' }] }));
    }
    if (parsed.hostname === 'www.wikidata.org') {
      return response(JSON.stringify({ entities: { Q123: {
        labels: { es: { value: 'Abansol' } },
        aliases: {},
        claims: { P856: [{ mainsnak: { datavalue: { value: 'https://www.abansol.com' } } }] },
      } } }));
    }
    if (parsed.hostname === 'www.abansol.com' || parsed.hostname === 'abansol.com') {
      return response('<html lang="es"><title>Abansol | Energía</title><body>oficina@abansol.com</body></html>');
    }
    if (parsed.pathname === '/robots.txt') return response('User-agent: *\nDisallow:');
    return response('');
  };
  const result = await crawler.rastrearEmpresa('Abansol', 'es', {
    fetchImpl, sleep: sinEsperas, credibilityFn: () => true,
  });
  assert.equal(result.resultado, 'correo');
  assert.equal(result.email, 'oficina@abansol.com', JSON.stringify(result));
  assert.equal(result.fuente, 'wikidata');
});

test('prefiere rrhh, excluye correos prohibidos y dominios ajenos', () => {
  const emails = [
    'info@abansol.com', 'dpo@abansol.com', 'privacidad@abansol.com',
    'rrhh@abansol.com', 'empleo@otraempresa.es',
  ];
  assert.equal(crawler.elegirCorreo(emails, 'abansol.com'), 'rrhh@abansol.com');
  assert.equal(crawler.elegirCorreo(['dpo@abansol.com', 'privacidad@abansol.com'], 'abansol.com'), null);
});

test('decodifica Cloudflare data-cfemail', () => {
  const key = 0x5a;
  const bytes = [...Buffer.from('info@abansol.com')];
  const encoded = [key, ...bytes.map((byte) => byte ^ key)]
    .map((byte) => byte.toString(16).padStart(2, '0')).join('');
  const email = crawler.decodeCloudflareEmail(encoded);
  assert.equal(email, 'info@abansol.com');
  assert.deepEqual(crawler.emailsEnHtml(`<span data-cfemail="${encoded}"></span>`), ['info@abansol.com']);
});

test('busca correo en página de Aviso legal enlazada desde portada', async () => {
  assert.deepEqual(crawler.parseLinks(
    '<html lang="es"><title>Abansol</title><a href="/aviso-legal">Aviso legal</a></html>',
    'https://www.abansol.com/'),
  ['https://www.abansol.com/aviso-legal']);
  assert.deepEqual(crawler.parseLinks(
    '<html lang="es"><title>Abansol</title><a href="/aviso-legal">Aviso legal</a></html>',
    'https://abansol.com/'),
  ['https://abansol.com/aviso-legal']);
  const requests = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    requests.push(parsed.href);
    if (parsed.hostname === 'www.wikidata.org' && parsed.searchParams.get('action') === 'wbsearchentities') {
      return response(JSON.stringify({ search: [{ id: 'Q8' }] }));
    }
    if (parsed.hostname === 'www.wikidata.org') {
      return response(JSON.stringify({ entities: { Q8: {
        labels: { es: { value: 'Abansol' } }, aliases: {},
        claims: { P856: [{ mainsnak: { datavalue: { value: 'https://www.abansol.com' } } }] },
      } } }));
    }
    if (parsed.pathname === '/robots.txt') return response('User-agent: *\nDisallow:');
    if (parsed.pathname === '/') {
      return response('<html lang="es"><title>Abansol</title><a href="/aviso-legal">Aviso legal</a></html>');
    }
    if (parsed.pathname === '/aviso-legal') return response('<p>contacto: oficina@abansol.com</p>');
    return response('');
  };
  const result = await crawler.rastrearEmpresa('Abansol', 'es', {
    fetchImpl, sleep: sinEsperas, credibilityFn: () => true,
  });
  assert.equal(result.email, 'oficina@abansol.com', JSON.stringify({ result, requests }));
});

test('Wikidata solo acepta etiqueta o alias coincidente y P856', () => {
  const search = { search: [{ id: 'Q1' }, { id: 'Q2' }] };
  const entities = { entities: {
    Q1: { labels: { es: { value: 'Abansol España' } }, aliases: {}, claims: { P856: [{ mainsnak: { datavalue: { value: 'https://wrong.test' } } }] } },
    Q2: { labels: { es: { value: 'Otra empresa' } }, aliases: {}, claims: { P856: [{ mainsnak: { datavalue: { value: 'https://wrong.test' } } }] } },
  } };
  assert.deepEqual(crawler.wikidataCoincide(search, entities, 'Abansol'), [
    { website: 'https://wrong.test', country: null, countryId: '' },
  ]);
  assert.deepEqual(crawler.wikidataCoincide(search, entities, 'Empresa distinta'), []);
});

test('no descarga una ruta prohibida por robots.txt', async () => {
  const requests = [];
  const fetchImpl = async (url) => {
    const parsed = new URL(url);
    requests.push(parsed.pathname);
    if (parsed.hostname === 'www.wikidata.org' && parsed.searchParams.get('action') === 'wbsearchentities') {
      return response(JSON.stringify({ search: [{ id: 'Q3' }] }));
    }
    if (parsed.hostname === 'www.wikidata.org') {
      return response(JSON.stringify({ entities: { Q3: {
        labels: { es: { value: 'Abansol' } }, aliases: {},
        claims: { P856: [{ mainsnak: { datavalue: { value: 'https://www.abansol.com' } } }] },
      } } }));
    }
    if (parsed.pathname === '/robots.txt') return response('User-agent: *\nDisallow: /contacto');
    if (parsed.pathname === '/') return response('<html lang="es"><title>Abansol</title></html>');
    return response('');
  };
  const result = await crawler.rastrearEmpresa('Abansol', 'es', {
    fetchImpl, sleep: sinEsperas, credibilityFn: () => true,
  });
  assert.equal(result.resultado, 'sin_correo');
  assert.equal(requests.includes('/contacto'), false);
});

test('SQL de guardado parametriza el nombre de la empresa', () => {
  const sql = crawler.sqlGuardarResultado();
  assert.match(sql, /:'empresa'/);
  assert.doesNotMatch(sql, /Gmv Group/);
});

test('SQL de selección aplica ventana, caducidad, país y periodo de intentos', () => {
  const sql = crawler.sqlSeleccionEmpresas();
  assert.match(sql, /"createdAt" >= now\(\) - interval '7 days'/);
  assert.match(sql, /"expiresAt" > now\(\) OR j\."expiresAt" IS NULL/);
  assert.match(sql, /interval '14 days'/);
  assert.match(sql, /LIMIT :'limite'::int/);
});

test('expande [at], extrae mailto y aplica prefijo disallow', () => {
  assert.deepEqual(crawler.emailsEnHtml(
    '<a href="mailto:empleo@abansol.com">empleo</a> info [at] abansol.com'),
  ['empleo@abansol.com', 'info@abansol.com']);
  const rules = crawler.robotsDisallowRules('User-agent: *\nDisallow: /contacto\nAllow: /');
  assert.equal(crawler.robotsImpide('/contacto/legal', rules), true);
});

test('comparte el intervalo de 300 ms entre peticiones concurrentes al mismo servidor', async () => {
  const waits = [];
  const client = crawler.crearClienteHttp({
    fetchImpl: async () => response('ok'),
    sleep: async (duration) => { waits.push(duration); },
  });
  const stateA = { httpCount: 0, deadline: Date.now() + 10000 };
  const stateB = { httpCount: 0, deadline: Date.now() + 10000 };
  await Promise.all([
    client.obtener('https://example.test/a', stateA),
    client.obtener('https://example.test/b', stateB),
  ]);
  assert.equal(stateA.httpCount + stateB.httpCount, 2);
  assert.equal(waits.length, 1);
  assert.ok(waits[0] > 0 && waits[0] <= 300);
});
