"use client";

/**
 * AVISOS DE GUZZI EN EL MÓVIL (19 dic 2026, Michel: «si ha llegado una oferta nueva, que te la mande»).
 *
 * La app de Android carga esta web, y el WebView no tiene el push del navegador: los avisos
 * le llegan por Firebase (lib/push-nativo.ts). Aquí la web, dentro de la app:
 *  - pide el permiso con una pregunta de Guzzi en su chat (PreguntaAvisos), no al abrir;
 *  - guarda el token del teléfono en /api/push/subscribe ({ fcm }) cada vez que se abre;
 *  - al tocar un aviso, abre lo que diga (el chat de Guzzi para las ofertas nuevas);
 *  - al cerrar sesión, borra el token: ese teléfono deja de recibir avisos de esa cuenta.
 *
 * SOLO desde la 1.0.10 de Android: las anteriores no llevan google-services.json y pedir
 * el token las cerraría. Se reconocen por «BuscayCurra-Android/x.y.z» (capacitor.config.ts).
 * iPhone: pendiente de la clave de APNs de Apple; hasta entonces no se intenta.
 */

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PushNotifications } from "@capacitor/push-notifications";
import { getSupabaseBrowser } from "@/lib/supabase-browser";
import { plataforma } from "@/lib/utils/platform";
import GuzziAvatar from "@/components/GuzziAvatar";

const PREGUNTADO = "avisosMovilPreguntado";
const VOLVER_A_PREGUNTAR_MS = 7 * 24 * 3600 * 1000;

/** ¿Esta app puede recibir avisos? Android con la app 1.0.10 o posterior. */
export function avisosMovilPosibles(): boolean {
  if (typeof window === "undefined" || plataforma() !== "android") return false;
  const m = navigator.userAgent.match(/BuscayCurra-Android\/(\d+)\.(\d+)\.(\d+)/);
  if (!m) return false;
  const [a, b, c] = m.slice(1).map(Number);
  return a > 1 || (a === 1 && (b > 0 || c >= 10));
}

/** Pide el token a Firebase y lo guarda para la cuenta con la sesión abierta. */
async function registrar(): Promise<boolean> {
  const { data: { session } } = await getSupabaseBrowser().auth.getSession();
  if (!session) return false;
  await PushNotifications.createChannel({
    id: "guzzi", name: "Ofertas de Guzzi", description: "Guzzi te avisa cuando sale una oferta para ti",
    importance: 4, visibility: 1, lightColor: "#22c55e",
  }).catch(() => {});
  const handles: { remove: () => Promise<void> }[] = [];
  let espera: ReturnType<typeof setTimeout> | undefined;
  try {
    let ok!: (t: string) => void, mal!: (e: Error) => void;
    const llega = new Promise<string>((a, b) => { ok = a; mal = b; });
    handles.push(await PushNotifications.addListener("registration", t => ok(t.value)));
    handles.push(await PushNotifications.addListener("registrationError", e => mal(new Error(e.error))));
    espera = setTimeout(() => mal(new Error("Firebase no ha dado token")), 20000);
    await PushNotifications.register();
    const token = await llega;
    const r = await fetch("/api/push/subscribe", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.access_token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ fcm: token }),
    });
    return r.ok;
  } finally {
    clearTimeout(espera);
    for (const h of handles) void h.remove();
  }
}

/** Va en el layout de /app: escucha los toques en los avisos y mantiene el token al día. */
export default function AvisosMovil() {
  const router = useRouter();
  useEffect(() => {
    if (!avisosMovilPosibles()) return;
    const quitar: { remove: () => Promise<void> }[] = [];
    void PushNotifications.addListener("pushNotificationActionPerformed", (accion) => {
      const url = String(accion.notification.data?.url || "/app/gusi");
      router.push(url.startsWith("/") && !url.startsWith("//") ? url : "/app/gusi");
    }).then(h => quitar.push(h));

    const sb = getSupabaseBrowser();
    const alDia = () => PushNotifications.checkPermissions()
      .then(p => { if (p.receive === "granted") return registrar(); })
      .catch(() => {});
    void alDia();
    const { data: { subscription } } = sb.auth.onAuthStateChange((evento) => {
      if (evento === "SIGNED_IN") void alDia();
      if (evento === "SIGNED_OUT") void PushNotifications.unregister().catch(() => {});
    });
    return () => { subscription.unsubscribe(); for (const h of quitar) void h.remove(); };
  }, [router]);
  return null;
}

/**
 * La pregunta de Guzzi en su chat: solo en la app que puede, si aún no ha dicho ni sí ni
 * no al permiso del sistema, y como mucho una vez por semana si la deja sin contestar.
 */
export function PreguntaAvisos({ logueado }: { logueado: boolean }) {
  const [estado, setEstado] = useState<"oculta" | "pregunta" | "pidiendo" | "hecho" | "denegado">("oculta");

  useEffect(() => {
    if (!logueado || !avisosMovilPosibles()) return;
    const antes = Number(localStorage.getItem(PREGUNTADO) || 0);
    if (Date.now() - antes < VOLVER_A_PREGUNTAR_MS) return;
    PushNotifications.checkPermissions().then(p => {
      if (p.receive === "prompt" || p.receive === "prompt-with-rationale") {
        localStorage.setItem(PREGUNTADO, String(Date.now()));
        setEstado("pregunta");
      }
    }).catch(() => {});
  }, [logueado]);

  async function activar() {
    setEstado("pidiendo");
    try {
      const p = await PushNotifications.requestPermissions();
      if (p.receive !== "granted") { setEstado("denegado"); return; }
      setEstado(await registrar() ? "hecho" : "denegado");
    } catch {
      setEstado("denegado");
    }
  }

  if (estado === "oculta") return null;
  const texto = estado === "hecho"
    ? "¡Hecho! En cuanto salga una oferta para ti, te aviso aquí en el móvil."
    : estado === "denegado"
      ? "Vale, sin avisos. Si cambias de idea: Ajustes › Aplicaciones › BuscayCurra › Notificaciones."
      : "🔔 ¿Te aviso en el móvil cuando salga una oferta nueva para ti? Así no se te escapa ninguna.";
  return (
    <div className="flex justify-start gap-2.5" data-prueba="pregunta-avisos">
      <GuzziAvatar size={28} />
      <div className="max-w-[85%] space-y-2">
        <div className="px-4 py-3 text-sm leading-relaxed"
          style={{ background: "#1e212b", color: "#e2e8f0", border: "1px solid #2d3142", borderRadius: "4px 18px 18px 18px" }}>
          {texto}
        </div>
        {(estado === "pregunta" || estado === "pidiendo") && (
          <div className="flex gap-2">
            <button onClick={activar} disabled={estado === "pidiendo"}
              className="px-4 py-2 rounded-xl text-sm font-semibold"
              style={{ background: "#22c55e", color: "#0a1208" }}>
              {estado === "pidiendo" ? "Un momento…" : "Sí, avísame"}
            </button>
            <button onClick={() => setEstado("oculta")} disabled={estado === "pidiendo"}
              className="px-4 py-2 rounded-xl text-sm"
              style={{ background: "transparent", color: "#94a3b8", border: "1px solid #2d3142" }}>
              Ahora no
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
