/**
 * lib/salarios/oficial.ts — Cuánto se cobra por un oficio en España, con datos del INE.
 *
 * POR QUÉ (22 dic 2026). Michel le preguntó a Guzzi por el sueldo medio de camarero
 * en Navarra y le dijo que no lo sabía. Con nuestras ofertas no se puede contestar:
 * de camarero en Navarra había 12, y una con sueldo. El INE publica la media por
 * oficio y por comunidad; scripts/generar-salarios-ine.mjs las junta en un fichero.
 */
import datos from "@/lib/salarios/ine-ocupaciones.json";
import { provinciaEnTexto } from "@/lib/cursos/plazas/provincias";
import { smi } from "@/lib/salarios/smi";

type Clave = keyof typeof datos.ocupaciones;
type Comunidad = keyof typeof datos.comunidades;

const llano = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

/** En orden: lo concreto antes que lo general ("camarera de pisos" es limpieza, no barra). */
const OFICIOS: Array<[RegExp, Clave]> = [
  [/camarer\w+ de pisos|limpi|kelly|kellys|conserje/, "limpieza"],
  [/(ayudante|auxiliar|pinche).{0,8}cocina|pinche|friegaplatos|office/, "ayudante_cocina"],
  [/camarer|barman|bartender|barista|meser[oa]|cociner|\bchef\b|pizzer|hosteler/, "hosteleria"],
  [/auxiliar.{0,14}(enfermer|geriatr|clinica)|\btcae\b|gerocultor|celador/, "auxiliar_enfermeria"],
  [/laboratorio|higienista|radiolog|tecnic\w+ sanitari|emergencias sanitarias/, "tecnico_sanitario"],
  [/enfermer|\bmedic[oa]s?\b|fisioterap|farmaceutic|veterinari/, "sanitario"],
  [/cuidador|ninera|canguro|ayuda a domicilio|emplead\w+ de hogar|cuidar (a )?(mayores|ancian|ninos)/, "cuidador"],
  [/gruista|retroexcav|maquinista|maquinaria pesada/, "maquinaria"],
  [/conductor|chofer|camioner|repartidor|transportista|taxista|mensajer|autobus/, "conductor"],
  [/carretiller|carretilla|almacen|reponedor|preparador\w* de pedidos|picking|descarg|\bmozo\b/, "almacen"],
  [/peon.{0,14}(obra|construccion|albanil)/, "peon_obra"],
  [/albanil|encofrad|ferralla|yeser|carpinter\w+ de obra/, "albanil"],
  [/fontaner|\bpintor|escayol|solador|alicatad|climatiz|calefactor/, "acabados"],
  [/electricist|electromecanic/, "electricista"],
  [/soldad|chapista|calderer|cerrajer|herrero/, "soldador"],
  [/mecanic|tecnic\w+ de mantenimiento/, "mecanico"],
  [/panader|pasteler|carnicer|pescader|charcuter/, "alimentacion"],
  [/carpinter|ebanista|costurer|modista|sastre/, "madera_textil"],
  [/peon.{0,10}(agric|campo|forestal)|temporer|jornaler|vendimia|recolect/, "peon_campo"],
  [/jardiner|agricultor|tractorista/, "jardinero"],
  [/operador\w* de maquin/, "operador"],
  [/operari|\bpeon|fabrica|cadena de montaje|manipulador/, "operario"],
  [/cajer/, "cajero"],
  [/dependient|vendedor|tienda/, "dependiente"],
  [/comercial|representante|agente de ventas/, "comercial"],
  [/recepcion|teleoperador|telefonista|call center/, "recepcion"],
  [/contable|contabilidad/, "contable"],
  [/administrativ|secretari|oficinista/, "administrativo"],
  [/tecnic\w+ informatic|soporte|helpdesk|administrador de sistemas/, "soporte"],
  [/programador|desarrollador|informatic|developer|ingenier\w+ de software/, "programador"],
  [/ingenier|arquitect/, "ingeniero"],
  [/abogad/, "abogado"],
  [/peluquer|esteticist|esthetic|barber|masajist/, "personales"],
  [/maestr|profesor|docente/, "profesor"],
  [/monitor|integrador|trabajador\w* social|educador|socorrist|entrenador/, "social"],
  [/vigilante|seguridad privada|guardia de seguridad/, "seguridad"],
  [/\bdirector|\bgerente/, "directivo"],
];

const PROVINCIA_A_COMUNIDAD: Record<string, Comunidad> = Object.fromEntries((
  [["Andalucía", "04 11 14 18 21 23 29 41"], ["Aragón", "22 44 50"], ["Asturias", "33"], ["Baleares", "07"], ["Canarias", "35 38"],
    ["Cantabria", "39"], ["Castilla y León", "05 09 24 34 37 40 42 47 49"], ["Castilla-La Mancha", "02 13 16 19 45"],
    ["Cataluña", "08 17 25 43"], ["Comunidad Valenciana", "03 12 46"], ["Extremadura", "06 10"], ["Galicia", "15 27 32 36"],
    ["Madrid", "28"], ["Murcia", "30"], ["Navarra", "31"], ["País Vasco", "01 20 48"], ["La Rioja", "26"]] as Array<[Comunidad, string]>
).flatMap(([c, codigos]) => codigos.split(" ").map((p) => [p, c])));

const OTROS_NOMBRES: Array<[RegExp, Comunidad]> = [
  [/euskadi|vizcaya|guipuzcoa/, "País Vasco"], [/catalunya|costa brava/, "Cataluña"], [/balear|mallorca|ibiza|menorca/, "Baleares"],
  [/tenerife|gran canaria|lanzarote|fuerteventura/, "Canarias"], [/costa del sol|marbella|jerez|algeciras/, "Andalucía"],
];

/** El oficio que se nombra en el texto, o null. */
export function oficioEnTexto(texto: string): Clave | null {
  const t = llano(texto || "");
  return OFICIOS.find(([re]) => re.test(t))?.[1] ?? null;
}

/** La comunidad que se nombra en el texto (por su nombre, su provincia o una ciudad), o null. */
export function comunidadEnTexto(texto: string): Comunidad | null {
  const t = llano(texto || "");
  const directa = (Object.keys(datos.comunidades) as Comunidad[]).sort((a, b) => b.length - a.length).find((c) => t.includes(llano(c)));
  if (directa) return directa;
  const otra = OTROS_NOMBRES.find(([re]) => re.test(t));
  if (otra) return otra[1];
  const codigo = provinciaEnTexto(texto || "");
  return codigo ? PROVINCIA_A_COMUNIDAD[codigo] ?? null : null;
}

/** Donde el INE junta oficios que cobran muy distinto, se dice: si no, la media engaña. */
const MEZCLAS: Partial<Record<Clave, string>> = {
  sanitario: "Ojo, el INE junta a médicos, enfermeras y fisioterapeutas: un médico está por encima de esta media, y enfermería y fisioterapia por debajo.",
  seguridad: "Ojo, el INE junta a vigilantes privados con policías y bomberos: un vigilante privado cobra bastante menos que esta media.",
  maquinaria: "Ojo, el INE junta a gruistas y operadores de maquinaria pesada con maquinistas de tren.",
};
const CON_CARNE = "Es la media de los mozos de almacén; con carné y puesto de carretillero se suele cobrar algo más.";

export interface SueldoOficial {
  /** Cómo llama el INE al grupo: "camareros y cocineros". */
  grupo: string;
  /** null = España entera. */
  comunidad: string | null;
  /** Bruto al año a jornada completa, redondeado a 100 €. */
  anual: number;
  anualEspana: number;
  /** Año del dato del INE. */
  anio: number;
  /** La media sale por debajo del salario mínimo: en ese oficio se cobra el mínimo. */
  enElMinimo: boolean;
  /** Lo que hay que avisar de esta media. */
  matiz: string;
}

/** «camareros y cocineros 1.750, ayudantes de cocina 1.610…»: brutos al mes en 12 pagas, para el prompt. */
export const mediasDeEspana = () =>
  Object.values(datos.ocupaciones)
    .map((o) => `${o.dicho} ${(Math.round(Math.max(o.anual, smi().anual) / 120) * 10).toLocaleString("es-ES", { useGrouping: true })}`)
    .join(", ");

const aCien = (n: number) => Math.round(n / 100) * 100;

export function sueldoOficial(oficio: string, lugar = ""): SueldoOficial | null {
  const clave = oficioEnTexto(oficio);
  if (!clave) return null;
  const o = datos.ocupaciones[clave];
  const comunidad = comunidadEnTexto(lugar);
  const factor = comunidad ? (datos.comunidades[comunidad] as Record<string, number>)[o.gran] ?? 1 : 1;
  const anual = o.anual * factor;
  const minimo = smi().anual;
  return {
    grupo: o.dicho, comunidad, anio: datos.anio,
    anual: aCien(Math.max(anual, minimo)), anualEspana: aCien(Math.max(o.anual, minimo)),
    enElMinimo: anual <= minimo,
    matiz: /carretill/.test(llano(oficio)) ? CON_CARNE : MEZCLAS[clave] ?? "",
  };
}
