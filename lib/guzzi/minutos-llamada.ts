/**
 * lib/guzzi/minutos-llamada.ts — Los minutos de llamada con Guzzi de cada persona, por mes.
 *
 * Al empezar se apartan los segundos que puede durar la llamada (como mucho una
 * sesión, 15 min) y al colgar se devuelven los que no se usaron, medidos con el
 * reloj del servidor. Si alguien no avisa al colgar, se queda apartado lo que
 * podía durar: así nunca se habla más de lo que tiene el plan.
 *
 * En Redis. Si Redis no contesta, en producción no se llama (cada minuto cuesta);
 * en la web de pruebas, que no tiene Redis, se cuenta en memoria.
 */

import { getRedis } from "@/lib/rate-limit-user";

const memoria = new Map<string, number | string>();
const enPruebas = process.env.NODE_ENV !== "production";

/** Lo que hace falta de Redis, o el apaño en memoria de la web de pruebas. Null: no se puede contar. */
async function almacen() {
  const r = getRedis();
  if (r) {
    try {
      await r.ping();
      return {
        num: async (k: string) => Number(await r.get(k)) || 0,
        sumar: async (k: string, n: number, seg: number) => { await r.incrby(k, n); await r.expire(k, seg); },
        leer: (k: string) => r.get(k),
        poner: async (k: string, v: string, seg: number) => { await r.set(k, v, "EX", seg); },
        quitar: async (k: string) => (await r.del(k)) === 1,
      };
    } catch { /* sin Redis */ }
  }
  if (!enPruebas) return null;
  return {
    num: async (k: string) => Number(memoria.get(k)) || 0,
    sumar: async (k: string, n: number) => { memoria.set(k, (Number(memoria.get(k)) || 0) + n); },
    leer: async (k: string) => (memoria.has(k) ? String(memoria.get(k)) : null),
    poner: async (k: string, v: string) => { memoria.set(k, v); },
    quitar: async (k: string) => memoria.delete(k),
  };
}

const mes = () => new Date().toISOString().slice(0, 7);
const claveUso = (uid: string) => `llamada:seg:${uid}:${mes()}`;
const claveReserva = (id: string) => `llamada:res:${id}`;
const CUARENTA_DIAS = 40 * 86400;

/** Segundos que le quedan este mes, o null si no se puede contar. */
export async function segundosQueQuedan(uid: string, minutosPlan: number): Promise<number | null> {
  const a = await almacen();
  if (!a) return null;
  return Math.max(0, minutosPlan * 60 - (await a.num(claveUso(uid))));
}

/** Aparta `segundos` para una llamada. Devuelve el id de la reserva, o null si no se puede contar. */
export async function apartar(uid: string, segundos: number): Promise<string | null> {
  const a = await almacen();
  if (!a) return null;
  const id = crypto.randomUUID();
  await a.sumar(claveUso(uid), segundos, CUARENTA_DIAS);
  await a.poner(claveReserva(id), JSON.stringify({ uid, clave: claveUso(uid), inicio: Date.now(), segundos }), 86400);
  return id;
}

/**
 * El tope de todos los del plan gratis juntos, por día. Cuenta lo apartado, no lo
 * hablado (no se devuelve al colgar): así se queda siempre por debajo.
 * False si ya no cabe o no se puede contar.
 */
export async function cabeEnCupoGratis(segundos: number, topeMinutos: number): Promise<boolean> {
  const a = await almacen();
  if (!a) return false;
  const clave = `llamada:gratis:${new Date().toISOString().slice(0, 10)}`;
  await a.sumar(clave, segundos, 2 * 86400);
  if ((await a.num(clave)) <= topeMinutos * 60) return true;
  await a.sumar(clave, -segundos, 2 * 86400);
  return false;
}

/** Al colgar: devuelve lo que no se habló. Solo una vez por reserva y solo a su dueño. */
export async function devolver(uid: string, id: string): Promise<number> {
  const a = await almacen();
  if (!a || !/^[0-9a-f-]{36}$/.test(id)) return 0;
  const crudo = await a.leer(claveReserva(id));
  if (!crudo) return 0;
  const r = JSON.parse(crudo) as { uid: string; clave: string; inicio: number; segundos: number };
  if (r.uid !== uid || !(await a.quitar(claveReserva(id)))) return 0;
  const usados = Math.min(r.segundos, Math.ceil((Date.now() - r.inicio) / 1000));
  const sobran = r.segundos - usados;
  if (sobran > 0) await a.sumar(r.clave, -sobran, CUARENTA_DIAS);
  return usados;
}
