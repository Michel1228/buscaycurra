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
        claims: { P452: [{}], P856: [{ mainsnak: { datavalue: { value: 'https://www.abansol.com' } } }] },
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

test('solo acepta buzones de contacto permitidos y rechaza el correo comercial de Obramat', () => {
  assert.equal(crawler.elegirCorreo(['airesacondicionados@obramat.es'], 'obramat.es', 'es'), null);
  assert.equal(crawler.elegirCorreo(['ventas@obramat.es'], 'obramat.es', 'es'), null);
  assert.equal(crawler.elegirCorreo(['info@kpmg.es'], 'kpmg.es', 'es'), 'info@kpmg.es');
  assert.equal(crawler.elegirCorreo(['hr@empresa.com'], 'empresa.com', 'es'), 'hr@empresa.com');
  assert.equal(crawler.elegirCorreo(['christian@empresa.es'], 'empresa.es', 'es'), null);
  // Correos de personas que empiezan como una raíz corta.
  assert.equal(crawler.elegirCorreo(['hrodriguez@empresa.es'], 'empresa.es', 'es'), null);
  assert.equal(crawler.elegirCorreo(['cvazquez@empresa.es'], 'empresa.es', 'es'), null);
  assert.equal(crawler.elegirCorreo(['informatica@empresa.es'], 'empresa.es', 'es'), null);
  // Variantes legítimas.
  assert.equal(crawler.elegirCorreo(['rrhh.madrid@empresa.es'], 'empresa.es', 'es'), 'rrhh.madrid@empresa.es');
  assert.equal(crawler.elegirCorreo(['recursos.humanos@empresa.es'], 'empresa.es', 'es'), 'recursos.humanos@empresa.es');
  assert.equal(crawler.elegirCorreo(['info2@empresa.es'], 'empresa.es', 'es'), 'info2@empresa.es');
});

test('descarta correos de ejemplo como name@capgemini.com', () => {
  for (const local of [
    'name', 'nombre.apellido', 'tunombre', 'yourname', 'john.doe',
    'empleo.nombre', 'info.john', 'info.example', 'ejemplo',
  ]) {
    assert.equal(crawler.elegirCorreo([`${local}@capgemini.com`], 'capgemini.com', 'es'), null, local);
  }
});

test('descarta buzones marcados con otro país y acepta el país de la oferta', () => {
  assert.equal(crawler.elegirCorreo(
    ['contacto-ecuador@salesland.net'], 'salesland.net', 'es'), null);
  assert.equal(crawler.elegirCorreo(
    ['contacto-ec@salesland.net'], 'salesland.net', 'es'), null);
  assert.equal(crawler.elegirCorreo(
    ['info.mx@empresa.com'], 'empresa.com', 'es'), null);
  assert.equal(crawler.elegirCorreo(
    ['contacto-espana@empresa.com'], 'empresa.com', 'es'), 'contacto-espana@empresa.com');
  assert.equal(crawler.elegirCorreo(
    ['info.es@empresa.com'], 'empresa.com', 'es'), 'info.es@empresa.com');
  assert.equal(crawler.elegirCorreo(
    ['info-pt@empresa.com'], 'empresa.com', 'pt'), 'info-pt@empresa.com');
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
        claims: { P452: [{}], P856: [{ mainsnak: { datavalue: { value: 'https://www.abansol.com' } } }] },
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
    Q1: { labels: { es: { value: 'Abansol España' } }, aliases: {}, claims: {
      P452: [{}], P856: [{ mainsnak: { datavalue: { value: 'https://wrong.test' } } }],
    } },
    Q2: { labels: { es: { value: 'Otra empresa' } }, aliases: {}, claims: {
      P452: [{}], P856: [{ mainsnak: { datavalue: { value: 'https://wrong.test' } } }],
    } },
  } };
  assert.deepEqual(crawler.wikidataCoincide(search, entities, 'Abansol'), [
    { website: 'https://wrong.test', country: null, countryId: '' },
  ]);
  assert.deepEqual(crawler.wikidataCoincide(search, entities, 'Empresa distinta'), []);
});

test('Wikidata descarta Tous cuando la coincidencia es un municipio con población', () => {
  const search = { search: [{ id: 'QTousMunicipio' }] };
  const entities = { entities: { QTousMunicipio: {
    labels: { es: { value: 'Tous' } }, aliases: {},
    claims: {
      P1082: [{}],
      P856: [{ mainsnak: { datavalue: { value: 'https://www.tous.es' } } }],
    },
  } } };
  assert.deepEqual(crawler.wikidataCoincide(search, entities, 'Tous'), []);
});

test('Wikidata descarta entidades de persona', () => {
  const search = { search: [{ id: 'QPersona' }] };
  const entities = { entities: { QPersona: {
    labels: { es: { value: 'Tous' } }, aliases: {},
    claims: {
      P31: [{ mainsnak: { datavalue: { value: { id: 'Q5' } } } }],
      P856: [{ mainsnak: { datavalue: { value: 'https://tous.example' } } }],
    },
  } } };
  assert.deepEqual(crawler.wikidataCoincide(search, entities, 'Tous'), []);
});

test('Wikidata rechaza coincidencias de organización ambiguas con webs distintas', () => {
  const search = { search: [{ id: 'QEmpresa1' }, { id: 'QEmpresa2' }] };
  const entity = (website) => ({
    labels: { es: { value: 'Tous' } }, aliases: {},
    claims: {
      P452: [{}],
      P856: [{ mainsnak: { datavalue: { value: website } } }],
    },
  });
  const entities = { entities: {
    QEmpresa1: entity('https://www.tous.es'),
    QEmpresa2: entity('https://tous-joyeria.example'),
  } };
  assert.deepEqual(crawler.wikidataCoincide(search, entities, 'Tous'), []);
});

test('rastrearEmpresa exige el comprobador de credibilidad', async () => {
  await assert.rejects(
    crawler.rastrearEmpresa('Abansol', 'es'),
    /Se requiere correoCreibleParaOferta/,
  );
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
        claims: { P452: [{}], P856: [{ mainsnak: { datavalue: { value: 'https://www.abansol.com' } } }] },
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
  assert.match(sql, /"createdAt" >= now\(\) - interval '3 days'/);
  assert.match(sql, /"expiresAt" > now\(\) OR j\."expiresAt" IS NULL/);
  assert.match(sql, /interval '14 days'/);
  assert.match(sql, /LIMIT :'limite'::int/);
  assert.match(sql, /OFFSET :'saltar'::int/);
  assert.match(sql, /translate\(lower\(trim\(j\.company\)\), 'áéíóúüñ', 'aeiouun'\)/);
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

test('psql recibe el SQL por stdin, sin -c, y activa salida -tA', () => {
  let invocation;
  const output = crawler.psql('SELECT :\'empresa\'', { empresa: 'Tous' }, 180000,
    (command, args, options) => {
      invocation = { command, args, options };
      return Buffer.from('Tous\n');
    });
  assert.equal(invocation.command, 'docker');
  assert.ok(invocation.args.includes('-tA'));
  assert.equal(invocation.args.includes('-c'), false);
  assert.equal(invocation.options.input, 'SELECT :\'empresa\'');
  assert.equal(invocation.options.timeout, 180000);
  assert.equal(output.toString(), 'Tous\n');
});

test('un error al guardar una empresa se registra y no detiene el lote', async () => {
  const output = [];
  const originalLog = console.log;
  let saveAttempts = 0;
  let selectionVariables;
  const fakePsql = (sql, variables, timeout) => {
    if (sql.includes('FROM "JobListing"')) {
      assert.equal(timeout, crawler.TIMEOUT_SELECCION_MS);
      selectionVariables = variables;
      return JSON.stringify([
        { empresa: 'Empresa Uno', pais: 'es', ofertas: 3 },
        { empresa: 'Empresa Dos', pais: 'es', ofertas: 2 },
      ]);
    }
    assert.ok(timeout > 0 && timeout <= crawler.TIMEOUT_GUARDADO_MS);
    saveAttempts += 1;
    if (saveAttempts === 1) throw new Error('fallo simulado');
    return '';
  };
  console.log = (line) => output.push(line);
  try {
    const stats = await crawler.ejecutar(['2', '--saltar=120'], {
      createTable: false,
      psql: fakePsql,
      credibilityFn: () => true,
      rastrearEmpresa: async () => ({
        resultado: 'correo', fuente: 'wikidata', dominio: 'empresa.example',
        email: 'rrhh@empresa.example', rechazadas: 0,
      }),
    });
    assert.equal(stats.encontradas, 2);
  } finally {
    console.log = originalLog;
  }
  assert.equal(saveAttempts, 2);
  assert.deepEqual(selectionVariables, { limite: 2, saltar: 120 });
  assert.equal(output.filter((line) => line.includes('Empresa Uno (es)')).length, 1);
  assert.equal(output.filter((line) => line.includes('Empresa Dos (es)')).length, 1);
  assert.ok(output.some((line) => line.includes('error al guardar: fallo simulado')));
});

test('el límite predeterminado es 50', () => {
  assert.equal(crawler.argumentoLimite([]), 50);
  assert.equal(crawler.argumentoLimite(['--prueba']), 50);
  assert.equal(crawler.argumentoLimite(['25', '--prueba']), 25);
});

test('analiza el desplazamiento --saltar=N', () => {
  assert.equal(crawler.argumentoSaltar([]), 0);
  assert.equal(crawler.argumentoSaltar(['--saltar=120', '--prueba']), 120);
  assert.equal(crawler.argumentoSaltar(['--saltar=-1']), 0);
  assert.equal(crawler.argumentoSaltar(['--saltar=999999999999999999999']), 0);
});

// Revisión del 20 dic 2026: Milliman (EE. UU.) dio contact@milliman.com para una
// oferta de Madrid. El buzón global de una multinacional de fuera no vale; el de
// su dominio español, sí.
for (const [correo, esperado] of [['contact@milliman.com', null], ['contacto@milliman.es', 'contacto@milliman.es']]) {
  test(`multinacional de otro país: ${correo} → ${esperado}`, async () => {
    const fetchImpl = async (url) => {
      const parsed = new URL(url);
      if (parsed.hostname === 'www.wikidata.org' && parsed.searchParams.get('action') === 'wbsearchentities') {
        return response(JSON.stringify({ search: [{ id: 'Q9' }] }));
      }
      if (parsed.hostname === 'www.wikidata.org') {
        return response(JSON.stringify({ entities: { Q9: {
          labels: { en: { value: 'Milliman' } }, aliases: {},
          claims: {
            P452: [{}], P17: [{ mainsnak: { datavalue: { value: { id: 'Q30' } } } }],
            P856: [{ mainsnak: { datavalue: { value: 'https://www.milliman.com' } } }],
          },
        } } }));
      }
      if (parsed.pathname === '/robots.txt') return response('User-agent: *\nDisallow:');
      if (parsed.hostname.endsWith('milliman.com')) {
        return response(`<html lang="en"><title>Milliman</title><body>Offices in Spain. ${correo}</body></html>`);
      }
      return response('');
    };
    const result = await crawler.rastrearEmpresa('Milliman', 'es', {
      fetchImpl, sleep: sinEsperas, credibilityFn: () => true,
    });
    assert.equal(result.email, esperado, JSON.stringify(result));
  });
}
