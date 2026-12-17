/**
 * lib/auth/destino.ts — A dónde volver después de registrarse o entrar.
 *
 * Quien llega de Google y pulsa un botón que lleva dentro de la app
 * ("Buscar ofertas en Suecia") no tiene cuenta: antes acababa en "Bienvenido
 * de vuelta" (el login) y se iba (18 oct 2026). Ahora va al registro con el
 * destino, que se guarda en la cuenta y se respeta al confirmar el correo.
 *
 * Solo rutas nuestras: "/app/...", los cursos ("/cursos/...") y Planes
 * ("/precios", con el plan elegido), sin "//" ni barras invertidas, para que
 * nadie use estos enlaces para mandar a la gente a otra web.
 *
 * 17 dic 2026 (contraste del informe de ChatGPT): los botones de plan y los
 * cursos perdían lo que la persona iba a hacer al darse de alta.
 */
export function destinoSeguro(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 300) return null;
  const nuestra = v.startsWith("/app/") || v.startsWith("/cursos/") || v === "/precios" || v.startsWith("/precios?");
  if (!nuestra || v.includes("//") || v.includes("\\") || /[\r\n]/.test(v)) return null;
  return v;
}

/** El plan que se eligió antes de tener cuenta: «/precios?plan=esencial» → "esencial". */
export function planDelDestino(v: string | null | undefined): "esencial" | "pro" | "empresa" | null {
  const m = /^\/precios\?plan=(esencial|pro|empresa)$/.exec(v || "");
  return m ? (m[1] as "esencial" | "pro" | "empresa") : null;
}

/** Cookie que dice "en este dispositivo ya ha habido una cuenta": login, no registro. */
export const COOKIE_CUENTA = "bc_cuenta";

/** Se pone al entrar o al confirmar el correo. Un año. */
export function marcarQueTieneCuenta(): void {
  try {
    document.cookie = `${COOKIE_CUENTA}=1; path=/; max-age=31536000; SameSite=Lax`;
  } catch { /* sin cookies, el login sigue funcionando igual */ }
}
