// Genera lib/salarios/ine-ocupaciones.json con los sueldos oficiales del INE (22 dic 2026).
//
// - Tabla 36830 (Encuesta Cuatrienal de Estructura Salarial 2022): media por oficio, España.
// - Tabla 36863 (la misma): media por comunidad, gran grupo de oficios y jornada.
// - Tabla 28186 (Encuesta Anual): media por grupo de oficios de cada año, para poner al día la de 2022.
//
// Cada oficio: media de 2022 × (último año / 2022 de su grupo). La media junta a quien trabaja media
// jornada, así que en los oficios con mucha (PARCIAL: hostelería, limpieza, tiendas, cuidados...) se
// lleva a JORNADA COMPLETA con lo que cobra su gran grupo a jornada completa.
// Cada comunidad: a medias entre lo que se paga allí en ese gran grupo y en todos los oficios (con
// solo el gran grupo, una región con poca muestra o mucha industria se disparaba).
// Contraste (22 dic 2026): camarero en Navarra sale 22.9xx €; su convenio ronda los 23.500 €.
//
// Se vuelve a lanzar cuando el INE publique año nuevo (hacia junio): node scripts/generar-salarios-ine.mjs
import { writeFileSync } from "node:fs";

const datos = async (t, n) => {
  const r = await fetch(`https://servicios.ine.es/wstempus/js/ES/DATOS_TABLA/${t}?nult=${n}`, { signal: AbortSignal.timeout(90000) });
  if (!r.ok) throw new Error(`INE tabla ${t}: HTTP ${r.status}`);
  return r.json();
};
// El INE pone la cifra en negativo cuando sale de poca muestra: vale, pero se apunta.
const cifra = (s, anio) => { const v = s?.Data?.find((d) => !anio || d.Anyo === anio)?.Valor; return typeof v === "number" ? v : null; };

const [oficios, regiones, anual] = await Promise.all([datos(36830, 1), datos(36863, 1), datos(28186, 6)]);

const GRANDES = {
  directivos: "Directores y gerentes",
  profesionales: "Técnicos y profesionales científicos e intelectuales",
  tecnicos: "Técnicos; profesionales de apoyo",
  oficina: "Empleados contables, administrativos y otros empleados de oficina",
  servicios: "Trabajadores de los servicios de restauración, personales, protección y vendedores",
  campo: "Trabajadores cualificados en el sector agrícola, ganadero, forestal y pesquero",
  oficio: "Artesanos y trabajadores cualificados de las industrias manufactureras y la construcción (excepto operadores de instalaciones y maquinaria)",
  maquinas: "Operadores de instalaciones y maquinaria, y montadores",
  elementales: "Ocupaciones elementales",
};
// clave → [nombre en la tabla del INE, grupo de la anual (para actualizar), gran grupo, cómo se dice]
const O = {
  hosteleria: ["Trabajadores asalariados de los servicios de restauración", "Trabajadores de los servicios de restauración y comercio", "servicios", "camareros y cocineros"],
  ayudante_cocina: ["Ayudantes de preparación de alimentos", "Trabajadores no cualificados en servicios (excepto transportes)", "elementales", "ayudantes de cocina"],
  limpieza: ["Otro personal de limpieza", "Trabajadores no cualificados en servicios (excepto transportes)", "elementales", "personal de limpieza"],
  dependiente: ["Dependientes en tiendas y almacenes", "Trabajadores de los servicios de restauración y comercio", "servicios", "dependientes"],
  cajero: ["Cajeros y taquilleros (excepto bancos)", "Trabajadores de los servicios de restauración y comercio", "servicios", "cajeros"],
  comercial: ["Representantes, agentes comerciales y afines", "Técnicos; profesionales de apoyo", "tecnicos", "comerciales y representantes"],
  recepcion: ["Empleados de agencias de viajes, recepcionistas y telefonistas; empleados de ventanilla y afines (excepto taquilleros)", "Empleados de oficina que atienden al público", "oficina", "recepcionistas y teleoperadores"],
  administrativo: ["Otros empleados administrativos sin tareas de atención al público", "Empleados de oficina que no atienden al público", "oficina", "administrativos"],
  contable: ["Empleados en servicios contables, financieros, y de servicios de apoyo a la producción y al transporte", "Empleados de oficina que no atienden al público", "oficina", "empleados de contabilidad y logística de oficina"],
  almacen: ["Peones del transporte, descargadores y reponedores", "Peones de la agricultura, pesca, construcción, industrias manufactureras y transportes", "elementales", "mozos de almacén, descargadores y reponedores"],
  maquinaria: ["Maquinistas de locomotoras, operadores de maquinaria agrícola y de equipos pesados móviles, y marineros", "Conductores y operadores de maquinaria móvil", "maquinas", "operadores de grúas y maquinaria pesada"],
  conductor: ["Conductores de vehículos para el transporte urbano o por carretera", "Conductores y operadores de maquinaria móvil", "maquinas", "conductores y repartidores"],
  peon_obra: ["Peones de la construcción y de la minería", "Peones de la agricultura, pesca, construcción, industrias manufactureras y transportes", "elementales", "peones de construcción"],
  albanil: ["Trabajadores en obras estructurales de construcción y afines", "Trabajadores cualificados de la construcción, excepto operadores de máquinas", "oficio", "albañiles y carpinteros de obra"],
  acabados: ["Trabajadores de acabado de construcciones e instalaciones (excepto electricistas), pintores y afines", "Trabajadores cualificados de la construcción, excepto operadores de máquinas", "oficio", "fontaneros, pintores e instaladores"],
  electricista: ["Trabajadores especializados en electricidad y electrotecnología", "Trabajadores cualificados de las industrias manufactureras, excepto operadores de instalaciones y máquinas", "oficio", "electricistas"],
  soldador: ["Soldadores, chapistas, montadores de estructuras metálicas, herreros, elaboradores de herramientas y afines", "Trabajadores cualificados de las industrias manufactureras, excepto operadores de instalaciones y máquinas", "oficio", "soldadores y chapistas"],
  mecanico: ["Mecánicos y ajustadores de maquinaria", "Trabajadores cualificados de las industrias manufactureras, excepto operadores de instalaciones y máquinas", "oficio", "mecánicos"],
  alimentacion: ["Trabajadores de la industria de la alimentación, bebidas y tabaco", "Trabajadores cualificados de las industrias manufactureras, excepto operadores de instalaciones y máquinas", "oficio", "panaderos, carniceros y pescaderos"],
  madera_textil: ["Trabajadores de la madera, textil, confección, piel, cuero, calzado y otros operarios en oficios", "Trabajadores cualificados de las industrias manufactureras, excepto operadores de instalaciones y máquinas", "oficio", "ebanistas y trabajadores del textil"],
  operario: ["Peones de las industrias manufactureras", "Peones de la agricultura, pesca, construcción, industrias manufactureras y transportes", "elementales", "peones y operarios de fábrica"],
  operador: ["Operadores de instalaciones y maquinaria fijas", "Operadores de instalaciones y maquinaria fijas, y montadores", "maquinas", "operadores de máquinas de fábrica"],
  personales: ["Trabajadores de los servicios personales", "Trabajadores de los servicios de salud y el cuidado de personas", "servicios", "peluqueros, esteticistas y otros servicios personales"],
  auxiliar_enfermeria: ["Trabajadores de los cuidados a las personas en servicios de salud", "Trabajadores de los servicios de salud y el cuidado de personas", "servicios", "auxiliares de enfermería y geriatría y celadores"],
  cuidador: ["Otros trabajadores de los cuidados a las personas", "Trabajadores de los servicios de salud y el cuidado de personas", "servicios", "cuidadores a domicilio y de niños"],
  sanitario: ["Profesionales de la salud", "Técnicos y profesionales científicos e intelectuales de la salud y la enseñanza", "profesionales", "profesionales de la salud (médicos, enfermeras y fisioterapeutas juntos)"],
  tecnico_sanitario: ["Técnicos sanitarios y profesionales de las terapias alternativas", "Técnicos; profesionales de apoyo", "tecnicos", "técnicos sanitarios"],
  profesor: ["Profesionales de la enseñanza infantil, primaria, secundaria y postsecundaria", "Técnicos y profesionales científicos e intelectuales de la salud y la enseñanza", "profesionales", "maestros y profesores"],
  social: ["Profesionales de apoyo de servicios jurídicos, sociales, culturales, deportivos y afines", "Técnicos; profesionales de apoyo", "tecnicos", "monitores e integradores sociales"],
  programador: ["Profesionales de las tecnologías de la información", "Otros técnicos y profesionales científicos e intelectuales", "profesionales", "programadores e informáticos"],
  soporte: ["Técnicos de las tecnologías de la información y las comunicaciones (TIC)", "Técnicos; profesionales de apoyo", "tecnicos", "técnicos informáticos"],
  ingeniero: ["Profesionales de la ciencias físicas, químicas, matemáticas y de las ingenierías", "Otros técnicos y profesionales científicos e intelectuales", "profesionales", "ingenieros y arquitectos"],
  abogado: ["Profesionales en derecho", "Otros técnicos y profesionales científicos e intelectuales", "profesionales", "abogados"],
  seguridad: ["Trabajadores de los servicios de protección y seguridad", "Trabajadores de los servicios de protección y seguridad", "servicios", "seguridad (vigilantes, policías y bomberos juntos)"],
  jardinero: ["Trabajadores cualificados en actividades agrícolas", "Trabajadores cualificados en el sector agrícola, ganadero, forestal y pesquero", "campo", "jardineros y agricultores"],
  peon_campo: ["Peones agrarios, forestales y de la pesca", "Peones de la agricultura, pesca, construcción, industrias manufactureras y transportes", "elementales", "peones del campo"],
  directivo: ["Directores y gerentes", "Directores y gerentes", "directivos", "directores y gerentes"],
};

const deOficio = (n) => oficios.find((s) => s.Nombre.startsWith(`Total Nacional. Dato base. Ambos sexos. ${n}. Media.`));
const deRegion = (r, g, j) => regiones.find((s) => s.Nombre.startsWith(`${r}. Dato base. Ambos sexos. ${GRANDES[g]}. ${j}. Salario medio bruto.`));
const deAnual = (n) => anual.find((s) => s.Nombre.startsWith(`${n}. Ambos sexos. Salario medio bruto.`));
const FT = "Jornada a tiempo completo", ANIO = Math.max(...deAnual("Todas las ocupaciones").Data.map((d) => d.Anyo));

const PARCIAL = new Set(["hosteleria", "ayudante_cocina", "limpieza", "dependiente", "cajero", "cuidador", "auxiliar_enfermeria", "personales", "recepcion", "social"]);
const TODAS = "Todas las ocupaciones";
const todas = (r) => cifra(regiones.find((s) => s.Nombre.startsWith(`${r}. Dato base. Ambos sexos. ${TODAS}. ${FT}. Salario medio bruto.`)));

const ocupaciones = {};
for (const [clave, [nombre, grupo, gran, dicho]] of Object.entries(O)) {
  const base = cifra(deOficio(nombre)), sube = cifra(deAnual(grupo), ANIO) / cifra(deAnual(grupo), 2022);
  const completa = PARCIAL.has(clave) ? cifra(deRegion("Total Nacional", gran, FT)) / cifra(deRegion("Total Nacional", gran, "Total")) : 1;
  if (!base || !Number.isFinite(sube) || !Number.isFinite(completa)) throw new Error(`sin datos de ${clave}: ${base} ${sube} ${completa}`);
  ocupaciones[clave] = { dicho, gran, anual: Math.round(Math.abs(base) * sube * completa) };
}
const NOMBRES = {
  "Andalucía": "Andalucía", "Aragón": "Aragón", "Asturias, Principado de": "Asturias", "Balears, Illes": "Baleares", "Canarias": "Canarias",
  "Cantabria": "Cantabria", "Castilla y León": "Castilla y León", "Castilla - La Mancha": "Castilla-La Mancha", "Cataluña": "Cataluña",
  "Comunitat Valenciana": "Comunidad Valenciana", "Extremadura": "Extremadura", "Galicia": "Galicia", "Madrid, Comunidad de": "Madrid",
  "Murcia, Región de": "Murcia", "Navarra, Comunidad Foral de": "Navarra", "País Vasco": "País Vasco", "Rioja, La": "La Rioja",
};
const comunidades = {};
for (const [ine, nombre] of Object.entries(NOMBRES)) {
  comunidades[nombre] = {};
  const general = todas(ine) / todas("Total Nacional");
  if (!Number.isFinite(general)) throw new Error(`sin datos de ${ine}`);
  for (const g of Object.keys(GRANDES)) {
    const v = cifra(deRegion(ine, g, FT)), es = cifra(deRegion("Total Nacional", g, FT));
    if (v && es) comunidades[nombre][g] = Math.round(((Math.abs(v) / es + general) / 2) * 1000) / 1000;
  }
}
writeFileSync(new URL("../lib/salarios/ine-ocupaciones.json", import.meta.url), JSON.stringify({ anio: ANIO, generado: new Date().toISOString().slice(0, 10), ocupaciones, comunidades }, null, 1) + "\n");
console.log(`${Object.keys(ocupaciones).length} oficios, ${Object.keys(comunidades).length} comunidades, año ${ANIO}`);
console.log("camarero Navarra:", Math.round(ocupaciones.hosteleria.anual * comunidades.Navarra.servicios), "· España:", ocupaciones.hosteleria.anual);
