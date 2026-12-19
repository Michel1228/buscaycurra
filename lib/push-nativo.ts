/**
 * AVISOS EN EL MÓVIL (19 dic 2026, Michel: «si ha llegado una oferta nueva, que te la mande»).
 *
 * La app de Android no recibe el push del navegador: el WebView no lo tiene. Los avisos le
 * llegan por Firebase Cloud Messaging (API HTTP v1, gratis). El token del teléfono se guarda
 * en push_subscriptions con el prefijo «fcm:» en el endpoint, así que send-alerts y el resto
 * de envíos lo recorren igual que una suscripción del navegador (lib/push-sender.ts).
 *
 * Proyecto de Firebase «buscaycurra-app». La cuenta de servicio va en FCM_CUENTA_SERVICIO
 * (el JSON de la clave en base64, una sola línea por el --env-file de Docker). Nunca en el
 * repositorio: la copia está en el fichero de credenciales local.
 */
import crypto from "node:crypto";

interface Cuenta { project_id: string; client_email: string; private_key: string }
export interface AvisoMovil { title: string; body: string; url: string }

let acceso: { token: string; caduca: number } | null = null;

function cuenta(): Cuenta {
  const b64 = process.env.FCM_CUENTA_SERVICIO;
  if (!b64) throw new Error("FCM_CUENTA_SERVICIO no configurada");
  return JSON.parse(Buffer.from(b64, "base64").toString("utf8")) as Cuenta;
}

/** Token de acceso de Google para FCM: JWT firmado con la cuenta de servicio, válido 1 h. */
async function tokenDeAcceso(c: Cuenta): Promise<string> {
  if (acceso && acceso.caduca > Date.now() + 60_000) return acceso.token;
  const ahora = Math.floor(Date.now() / 1000);
  const b64url = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const sinFirma = `${b64url({ alg: "RS256", typ: "JWT" })}.${b64url({
    iss: c.client_email, scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token", iat: ahora, exp: ahora + 3600,
  })}`;
  const firma = crypto.sign("RSA-SHA256", Buffer.from(sinFirma), c.private_key).toString("base64url");
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: `${sinFirma}.${firma}` }),
  });
  const j = await r.json() as { access_token?: string; expires_in?: number; error?: string };
  if (!r.ok || !j.access_token) throw new Error(`FCM: Google no da acceso (${r.status} ${j.error || ""})`);
  acceso = { token: j.access_token, caduca: Date.now() + (j.expires_in || 3600) * 1000 };
  return acceso.token;
}

/**
 * Manda el aviso a un teléfono. Si el token ya no vale (app desinstalada, sesión cerrada,
 * token de otro proyecto), el error lleva statusCode 410, como el push del navegador
 * caducado, y quien llama borra la suscripción. Con soloValidar, FCM comprueba todo sin
 * mandar nada: es lo que usa el banco de pruebas.
 */
export async function enviarAlMovil(token: string, aviso: AvisoMovil, soloValidar = false): Promise<void> {
  const c = cuenta();
  const r = await fetch(`https://fcm.googleapis.com/v1/projects/${c.project_id}/messages:send`, {
    method: "POST",
    headers: { authorization: `Bearer ${await tokenDeAcceso(c)}`, "content-type": "application/json" },
    body: JSON.stringify({
      validate_only: soloValidar,
      message: {
        token,
        notification: { title: aviso.title, body: aviso.body },
        // La app abre esta dirección al tocar el aviso (components/AvisosMovil.tsx).
        data: { url: aviso.url },
        android: { priority: "high", notification: { channel_id: "guzzi", color: "#22c55e" } },
      },
    }),
  });
  if (r.ok) return;
  const j = await r.json().catch(() => ({})) as { error?: { status?: string; message?: string; details?: { errorCode?: string }[] } };
  const codigo = j.error?.details?.find(d => d.errorCode)?.errorCode || j.error?.status || "";
  const tokenMuerto = codigo === "UNREGISTERED" || codigo === "SENDER_ID_MISMATCH"
    || (codigo === "INVALID_ARGUMENT" && /registration token/i.test(j.error?.message || ""));
  const e = new Error(`FCM ${r.status} ${codigo}: ${(j.error?.message || "").slice(0, 120)}`) as Error & { statusCode?: number };
  e.statusCode = tokenMuerto ? 410 : r.status;
  throw e;
}
