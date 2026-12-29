import { frasePromesaOfertas } from "@/lib/promesas";
import { cuantasOfertas } from "@/lib/cursos/cuantas-ofertas";
import { getPool } from "@/lib/db";
import { dominioSinCorreo } from "@/lib/cv-sender/direccion-segura";
import { apuntarCorreo, quedaSitioParaLoQuePuedeEsperar } from "@/lib/email/presupuesto-diario";
import type { NumerosContador } from "@/lib/metricas/contador";
import type { OfertasCiudad } from "@/lib/email/ofertas-para-correo";
import { LIMITS, DIAS_PRUEBA } from "@/lib/plan-limits";

const RESEND_API_URL = "https://api.resend.com/emails";
const FROM_ADDRESS = "BuscayCurra <noreply@buscaycurra.es>";

/**
 * ¿Esta dirección rebota? Entonces no se le escribe.
 *
 * Del 1 al 29 sep 2026 rebotaron 392 alertas a dos cuentas de prueba sin buzón,
 * más que las 218 que llegaron. Una tasa de rebote así hunde la entrega de todo
 * lo que sale de noreply@ (bienvenidas y recordatorios incluidos). Los rebotes
 * los anota el aviso de Resend en correos_rebotados (/api/cv-sender/entrega).
 *
 * Solo cuenta un rebote en firme, una queja de spam o dos rebotes cualesquiera.
 * Si la base no responde se envía igual: mejor un rebote que un aviso perdido.
 */
async function direccionQueRebota(to: string): Promise<boolean> {
  try {
    const { rows } = await getPool().query(
      `SELECT 1 FROM correos_rebotados WHERE email = $1 AND (permanente OR veces >= 2)`,
      [to.trim().toLowerCase()]
    );
    if (rows.length) console.warn(`[Resend] No se envía a ${to}: esa dirección rebota.`);
    if (rows.length) return true;
  } catch {
    // sin la base, se sigue con la comprobación del dominio
  }
  // Dominios que no reciben correo (p. ej. alertas a @buscaycurra.es, que no
  // tiene buzón): rebotan siempre y suben la tasa con la que Resend pausa la
  // cuenta entera (6 oct 2026).
  if (await dominioSinCorreo(to)) {
    console.warn(`[Resend] No se envía a ${to}: su dominio no recibe correo.`);
    return true;
  }
  return false;
}

async function sendEmail(to: string, subject: string, html: string): Promise<void> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey === "placeholder") {
    console.warn("[Resend] API key no configurada, email no enviado");
    return;
  }
  if (await direccionQueRebota(to)) return;

  const res = await fetch(RESEND_API_URL, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ from: FROM_ADDRESS, to: [to], subject, html }),
  });

  if (!res.ok) {
    const err = await res.text();
    console.error("[Resend] Error al enviar email:", err);
  } else {
    const data = await res.json() as { id?: string };
    console.log("[Resend] Email enviado:", data.id);
    await apuntarCorreo();
  }
}

/**
 * Igual que sendEmail, pero DICE SI SALIÓ.
 *
 * sendEmail se traga los fallos (registra en el log y sigue), que está bien
 * para un aviso suelto pero no para una tanda: sin esto, el recordatorio del
 * primer día daría por avisada a gente a la que no le llegó nada, y como solo
 * se manda una vez, se quedaría sin recibirlo para siempre.
 */
async function enviarCorreo(
  to: string,
  subject: string,
  html: string,
  opciones: { bajaUrl?: string | null; puedeEsperar?: boolean } = {}
): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey === "placeholder") {
    console.warn("[Resend] API key no configurada, email no enviado");
    return false;
  }
  // Lo que puede esperar (recordatorios, alertas, campañas) no se come el tope
  // diario de Resend: se deja para la siguiente pasada (lib/email/presupuesto-diario.ts).
  if (opciones.puedeEsperar && !(await quedaSitioParaLoQuePuedeEsperar())) {
    console.warn(`[Resend] Aplazado para no llegar al tope diario: ${subject.slice(0, 60)}`);
    return false;
  }
  if (await direccionQueRebota(to)) return false;
  // Con enlace de baja, las cabeceras estándar: Gmail y los demás enseñan un
  // botón "Cancelar suscripción" que da de baja con un clic (POST al enlace).
  const headers = opciones.bajaUrl
    ? { "List-Unsubscribe": `<${opciones.bajaUrl}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" }
    : undefined;
  try {
    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ from: FROM_ADDRESS, to: [to], subject, html, ...(headers ? { headers } : {}) }),
    });
    if (!res.ok) {
      console.error("[Resend] Error al enviar email:", (await res.text()).slice(0, 200));
      return false;
    }
    await apuntarCorreo();
    return true;
  } catch (err) {
    console.error("[Resend] Error de red al enviar email:", (err as Error).message);
    return false;
  }
}

/** Texto que escribe el usuario (el oficio de su CV) dentro del HTML del correo. */
function escaparHtml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

// ─── Plantilla base ───────────────────────────────────────────────────────────

function baseTemplate(headerContent: string, bodyContent: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <meta name="color-scheme" content="dark">
</head>
<body style="margin:0;padding:0;background:#090c10;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;">
<table width="100%" cellpadding="0" cellspacing="0" style="background:#090c10;padding:40px 16px 60px;">
  <tr><td align="center">
    <table width="100%" style="max-width:580px;" cellpadding="0" cellspacing="0">

      <!-- Logo -->
      <tr><td align="center" style="padding-bottom:28px;">
        <table cellpadding="0" cellspacing="0">
          <tr>
            <td style="background:linear-gradient(135deg,rgba(34,197,94,0.15),rgba(22,163,74,0.05));border:1px solid rgba(34,197,94,0.2);border-radius:14px;padding:10px 20px;">
              <span style="font-size:20px;line-height:1;vertical-align:middle;">🐛</span>
              <span style="color:#22c55e;font-weight:700;font-size:17px;letter-spacing:-0.3px;vertical-align:middle;margin-left:8px;">BuscayCurra</span>
            </td>
          </tr>
        </table>
      </td></tr>

      <!-- Card -->
      <tr><td style="background:#111520;border:1px solid #1e2538;border-radius:20px;overflow:hidden;">

        <!-- Header -->
        ${headerContent}

        <!-- Body -->
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="padding:36px 40px 40px;">
            ${bodyContent}
          </td></tr>
        </table>

      </td></tr>

      <!-- Footer -->
      <tr><td align="center" style="padding-top:28px;">
        <p style="margin:0;color:#374151;font-size:12px;line-height:1.9;">
          BuscayCurra · Tu empleo, nuestra misión<br>
          <a href="https://buscaycurra.es/app/perfil" style="color:#4b5563;text-decoration:none;">Mi cuenta</a>
          &nbsp;·&nbsp;
          <a href="https://buscaycurra.es" style="color:#4b5563;text-decoration:none;">Inicio</a>
        </p>
      </td></tr>

    </table>
  </td></tr>
</table>
</body>
</html>`;
}

function headerGradient(emoji: string, title: string, subtitle: string, color: string = "#22c55e"): string {
  const rgb = color === "#22c55e" ? "34,197,94" : color === "#3b82f6" ? "59,130,246" : "249,115,22";
  return `
    <table width="100%" cellpadding="0" cellspacing="0" style="background:linear-gradient(160deg,#0c1f14,#111520);border-bottom:1px solid rgba(${rgb},0.12);">
      <tr><td style="padding:40px;text-align:center;">
        <div style="font-size:46px;line-height:1;margin-bottom:16px;">${emoji}</div>
        <h1 style="margin:0 0 8px;color:${color};font-size:24px;font-weight:700;letter-spacing:-0.5px;">${title}</h1>
        <p style="margin:0;color:#64748b;font-size:14px;">${subtitle}</p>
      </td></tr>
    </table>`;
}

function ctaButton(text: string, url: string, color: string = "#22c55e"): string {
  return `<table width="100%" cellpadding="0" cellspacing="0">
    <tr><td align="center" style="padding-top:28px;">
      <a href="${url}" style="display:inline-block;background:linear-gradient(135deg,${color},${color}cc);color:#fff;text-decoration:none;padding:14px 36px;border-radius:12px;font-weight:700;font-size:14px;letter-spacing:0.2px;">${text}</a>
    </td></tr>
  </table>`;
}

function infoRow(label: string, value: string, valueColor: string = "#f1f5f9"): string {
  return `<tr>
    <td style="padding:14px 0;border-bottom:1px solid #1e2538;">
      <p style="margin:0 0 4px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;">${label}</p>
      <p style="margin:0;color:${valueColor};font-size:15px;font-weight:600;">${value}</p>
    </td>
  </tr>`;
}

// ─── Email de bienvenida ──────────────────────────────────────────────────────

export async function sendWelcomeEmail(userEmail: string, userName: string): Promise<void> {
  const firstName = userName.split(" ")[0];

  const header = headerGradient("🐛", `¡Hola, ${firstName}!`, "Tu asistente de empleo ya está listo");

  const body = `
    <p style="margin:0 0 24px;color:#94a3b8;font-size:15px;line-height:1.7;">
      Soy <strong style="color:#22c55e;">Guzzi</strong>, el asistente de BuscayCurra.
      A partir de ahora <strong style="color:#f1f5f9;">yo busco, tú decides</strong>. Solo tendrás que aparecer a la entrevista.
    </p>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f1520;border:1px solid #1e2538;border-radius:14px;margin-bottom:28px;">
      <tr><td style="padding:22px 24px;">
        <p style="margin:0 0 16px;color:#f1f5f9;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;">Primeros pasos</p>
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #1a2030;">
              <span style="font-size:18px;vertical-align:middle;">📎</span>
              <span style="color:#f1f5f9;font-size:14px;font-weight:600;vertical-align:middle;margin-left:12px;">Sube tu CV</span>
              <span style="display:block;margin-left:34px;color:#64748b;font-size:12px;margin-top:2px;">Guzzi lo analiza y lo mejora con IA</span>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 0;border-bottom:1px solid #1a2030;">
              <span style="font-size:18px;vertical-align:middle;">💬</span>
              <span style="color:#f1f5f9;font-size:14px;font-weight:600;vertical-align:middle;margin-left:12px;">Cuéntale qué buscas</span>
              <span style="display:block;margin-left:34px;color:#64748b;font-size:12px;margin-top:2px;">Sector, ubicación, jornada — Guzzi se adapta</span>
            </td>
          </tr>
          <tr>
            <td style="padding:10px 0;">
              <span style="font-size:18px;vertical-align:middle;">🚀</span>
              <span style="color:#f1f5f9;font-size:14px;font-weight:600;vertical-align:middle;margin-left:12px;">Aprueba y listo</span>
              <span style="display:block;margin-left:34px;color:#64748b;font-size:12px;margin-top:2px;">Carta de presentación personalizada, enviada por ti</span>
            </td>
          </tr>
        </table>
      </td></tr>
    </table>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:rgba(34,197,94,0.04);border:1px solid rgba(34,197,94,0.1);border-radius:12px;margin-bottom:8px;">
      <tr><td style="padding:16px 20px;text-align:center;">
        <p style="margin:0;color:#64748b;font-size:13px;line-height:1.6;">
          Tenemos <strong style="color:#22c55e;">${frasePromesaOfertas()}</strong> esperándote.
        </p>
      </td></tr>
    </table>

    ${ctaButton("Hablar con Guzzi →", "https://buscaycurra.es/app/gusi")}
  `;

  try {
    await sendEmail(userEmail, `¡Bienvenido/a a BuscayCurra, ${firstName}! 🐛`, baseTemplate(header, body));
  } catch (err) {
    console.error("[Resend] Error en bienvenida:", (err as Error).message);
  }
}

// ─── Correos con aspecto de correo personal ──────────────────────────────────
//
// El recordatorio del primer día iba con la plantilla oscura de marca y un
// asunto genérico ("te queda un paso en BuscayCurra"). Resultado medido del 23
// al 29 sep 2026: 78 personas avisadas, 76 entregados, 0 primeros CV, 1 envío.
// Los estudios de correo coinciden en que un correo sencillo, que parece
// escrito por una persona, consigue bastantes más clics que uno muy diseñado
// (HubSpot, Stripo), y en los portales de empleo gana el asunto concreto
// ("12 ofertas nuevas en tu ciudad"). Así que estos dos van en blanco, con
// texto corto, ofertas reales de su ciudad y un único enlace.

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function plantillaSencilla(cuerpo: string, pie: string): string {
  return `<!DOCTYPE html>
<html lang="es">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head>
<body style="margin:0;padding:0;background:#ffffff;">
<div style="max-width:560px;margin:0 auto;padding:24px 20px 28px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#1f2937;">
<!-- 12 nov 2026: sigue siendo un correo sencillo y en blanco (es lo que se
     lee: con la plantilla oscura de marca, 78 avisos dieron 0 CVs), pero ya
     no es anónimo: Guzzi y el nombre arriba, y el verde de la aplicación. -->
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 22px;border-collapse:collapse;"><tr>
<td style="padding:0 10px 0 0;vertical-align:middle;"><img src="https://buscaycurra.es/icon-192.png" width="36" height="36" alt="" style="display:block;border-radius:50%;border:2px solid #84cc16;"></td>
<td style="vertical-align:middle;font-size:17px;font-weight:800;letter-spacing:-0.2px;color:#0f172a;">Buscay<span style="color:#65a30d;">Curra</span></td>
</tr></table>
<div style="border-left:3px solid #a3e635;padding-left:16px;">
${cuerpo}
</div>
<p style="margin:28px 0 0;padding-top:14px;border-top:1px solid #e5e7eb;font-size:12px;line-height:1.6;color:#6b7280;">${pie}</p>
</div>
</body>
</html>`;
}

const P = `style="margin:0 0 16px;"`;
const ENLACE = `style="color:#15803d;font-weight:600;"`;

function listaOfertas(o: OfertasCiudad): string {
  return `<ul style="margin:0 0 16px;padding-left:20px;">${o.ofertas
    .map((x) => `<li style="margin:0 0 6px;"><a href="${x.url}" ${ENLACE}>${esc(x.titulo)}</a>${x.empresa ? ` — ${esc(x.empresa)}` : ""}</li>`)
    .join("")}</ul>`;
}

function frasesOfertas(ciudad: string, o: OfertasCiudad): { asunto: string; texto: string } {
  const plural = o.total !== 1;
  const cuantas = `${o.total} oferta${plural ? "s" : ""} nueva${plural ? "s" : ""}`;
  return {
    asunto: `hay ${cuantas} en ${ciudad} esta semana`,
    texto: `Esta semana ha${plural ? "n" : ""} salido ${cuantas} en ${esc(ciudad)}. ${o.ofertas.length > 1 ? "Las últimas" : "La última"}:`,
  };
}

/** "Sube tu CV" → "sube tu CV": solo la primera letra, que "CV" no pase a "cv". */
function enFrase(titulo: string): string {
  return titulo ? titulo.charAt(0).toLowerCase() + titulo.slice(1) : titulo;
}

function capitalizar(s: string): string {
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

// ─── Recordatorio del primer día ─────────────────────────────────────────────

/**
 * A quien se registró y se quedó a medias.
 *
 * Recuerda EL PASO QUE LE FALTA a esa persona, con su enlace, y le enseña las
 * ofertas nuevas de su ciudad como motivo para volver. Se manda UNA VEZ (ver
 * /api/onboarding/recordatorios), porque insistir a quien no quiere es la forma
 * más rápida de acabar en la carpeta de spam de todo el mundo.
 */
export async function sendPrimerDiaEmail(params: {
  email: string;
  nombre: string;
  paso: { titulo: string; porQue: string; ruta: string; textoBoton: string };
  pasosHechos: number;
  pasosTotales: number;
  ciudad?: string | null;
  ofertas?: OfertasCiudad | null;
}): Promise<boolean> {
  const primerNombre = esc((params.nombre || "").trim().split(" ")[0]);
  // El nombre limpio del sitio ("Tudela" aunque escribiera "Tudela navarra").
  const ciudad = params.ofertas?.lugar || capitalizar((params.ciudad || "").trim());
  const conOfertas = !!(ciudad && params.ofertas && params.ofertas.total > 0 && params.ofertas.ofertas.length);
  const o = conOfertas ? frasesOfertas(ciudad, params.ofertas!) : null;

  const asunto = o
    ? `${primerNombre ? `${primerNombre}, ` : ""}${o.asunto}`
    : `${primerNombre ? `${primerNombre}, te` : "Te"} falta un paso para empezar a mandar tu CV`;

  const cuerpo = `
<p ${P}>Hola${primerNombre ? ` ${primerNombre}` : ""}:</p>
<p ${P}>Te registraste en BuscayCurra hace unos días y se te quedó un paso a medias: <strong>${esc(enFrase(params.paso.titulo))}</strong>. ${esc(params.paso.porQue)}</p>
${o ? `<p ${P}>${o.texto}</p>${listaOfertas(params.ofertas!)}` : ""}
<p ${P}><a href="https://buscaycurra.es${params.paso.ruta}" ${ENLACE}>${esc(params.paso.textoBoton)} →</a> Se tarda un minuto.</p>
<p style="margin:0;">Un saludo,<br>Guzzi 🐛 y el equipo de BuscayCurra</p>`;

  return enviarCorreo(
    params.email,
    asunto,
    plantillaSencilla(cuerpo, "Solo te escribimos esto una vez. Si no te interesa, no tienes que hacer nada."),
    { puedeEsperar: true }
  );
}

// ─── Semana gratis de Esencial (18 dic 2026) ─────────────────────────────────

/** Lo que gana quien pasa a Esencial, en una lista corta. Cifras de LIMITS. */
function ventajasEsencialHtml(): string {
  const E = LIMITS.esencial;
  return `<ul style="margin:0 0 16px;padding-left:20px;">
<li style="margin:0 0 6px;"><strong>${E.enviosCVDia} envíos de CV al día</strong> (${E.enviosCVSemana} a la semana), en vez de ${LIMITS.free.enviosCVDia}</li>
<li style="margin:0 0 6px;">Lees y cambias la carta antes de que salga</li>
<li style="margin:0 0 6px;">${E.guzziMaxConsultasDia} consultas a Guzzi al día</li>
<li style="margin:0 0 6px;">Ensayos de entrevista con voz, sin límite</li>
</ul>`;
}

/**
 * A quien está en el plan gratis: que pruebe Esencial 7 días sin pagar.
 * Se manda UNA VEZ (ver /api/marketing/semana-gratis). Dice con claridad que
 * después se cobra y cómo no pagar nada: una prueba que sorprende con un cobro
 * se convierte en una devolución y en una mala reseña.
 */
export async function sendSemanaGratisEmail(params: { email: string; nombre: string; enviados: number }): Promise<boolean> {
  const primerNombre = esc((params.nombre || "").trim().split(" ")[0]);
  const F = LIMITS.free, E = LIMITS.esencial;
  const asunto = `${primerNombre ? `${primerNombre}, prueba` : "Prueba"} Esencial ${DIAS_PRUEBA} días gratis: ${E.enviosCVDia} CVs al día en vez de ${F.enviosCVDia}`;
  const situacion = params.enviados > 0
    ? `Hasta hoy Guzzi ha mandado <strong>${params.enviados} CV${params.enviados === 1 ? "" : "s"}</strong> por ti con el plan gratis, ${F.enviosCVDia} al día como mucho.`
    : `Con el plan gratis, Guzzi manda tu CV a ${F.enviosCVDia} empresas al día.`;
  const cuerpo = `
<p ${P}>Hola${primerNombre ? ` ${primerNombre}` : ""}:</p>
<p ${P}>${situacion} Con Esencial son <strong>${E.enviosCVDia} al día</strong>: cinco veces más empresas que reciben tu CV en la misma semana, y cada una es una oportunidad más de que te llamen.</p>
<p ${P}>Ahora puedes probarlo <strong>${DIAS_PRUEBA} días gratis</strong>:</p>
${ventajasEsencialHtml()}
<p ${P}>Si te convence, sigues por 2,99 € al mes, unos diez céntimos al día. Si no, lo cancelas desde tu perfil antes de que acaben los ${DIAS_PRUEBA} días y no pagas nada. Te avisamos antes del primer cobro.</p>
<p ${P}><a href="https://buscaycurra.es/precios?plan=esencial" ${ENLACE}>Probar ${DIAS_PRUEBA} días gratis →</a></p>
<p style="margin:0;">Un saludo,<br>Guzzi 🐛 y el equipo de BuscayCurra</p>`;
  return enviarCorreo(
    params.email,
    asunto,
    plantillaSencilla(cuerpo, `Solo te escribimos esto una vez. La prueba gratis es para quien no ha tenido antes un plan de pago. Si no te interesa, no tienes que hacer nada.`),
    { puedeEsperar: true }
  );
}

/**
 * Antes del primer cobro: la prueba se acaba. Cuenta lo que ha hecho en estos
 * días y lo que conserva si sigue, y cómo cancelar sin pagar. Una vez por
 * suscripción (ver /api/marketing/fin-prueba).
 */
export async function sendFinPruebaEmail(params: {
  email: string; nombre: string; plan: "esencial" | "pro"; finPrueba: Date; enviados: number;
}): Promise<boolean> {
  const primerNombre = esc((params.nombre || "").trim().split(" ")[0]);
  const nombrePlan = params.plan === "pro" ? "Pro" : "Esencial";
  const precio = params.plan === "pro" ? "9,99 € al mes" : "2,99 € al mes, unos diez céntimos al día";
  const dia = params.finPrueba.toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Madrid" });
  const L = LIMITS[params.plan];
  const logro = params.enviados > 0
    ? `En estos días Guzzi ha mandado <strong>${params.enviados} CV${params.enviados === 1 ? "" : "s"}</strong> por ti. Con el plan gratis habrían sido ${LIMITS.free.enviosCVDia} al día como mucho.`
    : `Todavía no has mandado ningún CV con tu prueba: aún te quedan días para que Guzzi lo mande a ${L.enviosCVDia} empresas al día.`;
  const asunto = `${primerNombre ? `Oye ${primerNombre}, tu` : "Tu"} prueba de ${nombrePlan} acaba el ${dia}`;
  const cuerpo = `
<p ${P}>Hola${primerNombre ? ` ${primerNombre}` : ""}:</p>
<p ${P}>Tu semana gratis de ${nombrePlan} termina el <strong>${dia}</strong>. ${logro}</p>
<p ${P}>Si sigues, no tienes que hacer nada: desde ese día son ${precio}, y mantienes:</p>
<ul style="margin:0 0 16px;padding-left:20px;">
<li style="margin:0 0 6px;"><strong>${L.enviosCVDia} envíos de CV al día</strong> (${L.enviosCVSemana} a la semana)</li>
<li style="margin:0 0 6px;">La carta, que lees y cambias antes de que salga</li>
<li style="margin:0 0 6px;">${L.guzziMaxConsultasDia} consultas a Guzzi al día y ensayos de entrevista sin límite</li>
</ul>
<p ${P}>Buscar trabajo es cuestión de llegar a más sitios antes que los demás, y eso es lo que hace tu plan cada día mientras tú haces otras cosas.</p>
<p ${P}>Si prefieres dejarlo, cancélalo antes de esa fecha y no se te cobra nada: <a href="https://buscaycurra.es/app/perfil?tab=plan" ${ENLACE}>Gestionar mi plan →</a></p>
<p style="margin:0;">Un saludo,<br>Guzzi 🐛 y el equipo de BuscayCurra</p>`;
  return enviarCorreo(
    params.email,
    asunto,
    plantillaSencilla(cuerpo, `Te escribimos porque tienes la prueba de ${nombrePlan} activa y queremos que sepas cuándo empieza el cobro.`),
  );
}

// ─── Confirma tu correo (al registrarse) ─────────────────────────────────────

/**
 * Lo mandamos nosotros al registrarse, ya con la sesión abierta (7 nov 2026):
 * desde que en Supabase está apagado "Confirm email" se entra sin confirmar,
 * pero para HACER algo (el CV, enviarlo, Guzzi) hay que confirmar. El enlace es
 * el firmado de siempre (lib/auth/confirmar-correo.ts) y deja dentro.
 * Sale en el momento: quien confirma lo hace en 1-3 minutos. Como mucho uno por
 * minuto y cinco al día por persona (/api/auth/verificar-correo).
 */
export async function sendVerificarCorreoEmail(params: { email: string; nombre: string; enlace: string }): Promise<boolean> {
  const primerNombre = esc((params.nombre || "").trim().split(" ")[0]);
  const cuerpo = `
<p ${P}>Hola${primerNombre ? ` ${primerNombre}` : ""}:</p>
<p ${P}>Ya tienes cuenta en BuscayCurra y puedes mirar ofertas, salarios y cursos. Para crear tu CV, enviarlo a las empresas o hablar con Guzzi falta un paso: confirmar que este correo es tuyo.</p>
<p style="margin:0 0 20px;"><a href="${params.enlace}" style="display:inline-block;background:#16a34a;color:#ffffff;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px;">Confirmar mi correo</a></p>
<p ${P}>Es un toque: te deja dentro, sin escribir la contraseña.</p>
<p style="margin:0;">Un saludo,<br>Guzzi 🐛 y el equipo de BuscayCurra</p>`;
  return enviarCorreo(
    params.email,
    `${primerNombre ? `${primerNombre}, confirma` : "Confirma"} tu correo para usar BuscayCurra`,
    plantillaSencilla(cuerpo, "Si no te has registrado tú en buscaycurra.es, no hagas nada: sin confirmar, la cuenta no se puede usar.")
  );
}

// ─── Te falta confirmar el correo ────────────────────────────────────────────

/**
 * A quien se registró y no confirmó el correo (ver /api/auth/recordar-confirmacion).
 * Desde el 7 nov 2026 se entra sin confirmar, pero no se puede USAR nada (el CV,
 * enviarlo, Guzzi): el texto dice "para usar", no "para entrar". Las cuentas de
 * antes que nunca confirmaron siguen sin poder entrar con la contraseña. Las
 * ofertas van sin enlace: el único enlace es el botón, que confirma y deja
 * dentro (/api/auth/confirmar).
 */
export async function sendConfirmarCorreoEmail(params: {
  email: string;
  nombre: string;
  fechaAlta: string; // "19 de octubre"
  enlace: string;
  ciudad?: string | null;
  ofertas?: OfertasCiudad | null;
  /**
   * 1 = primer aviso; 2 = el segundo y último, a los 5 días (7 nov 2026). El
   * primero dice que habrá uno más; a quien recibió el antiguo, que prometía
   * "solo una vez", no le llega el segundo (lo controla recordar-confirmacion).
   */
  vez?: 1 | 2;
}): Promise<boolean> {
  const primerNombre = esc((params.nombre || "").trim().split(" ")[0]);
  const ciudad = params.ofertas?.lugar || capitalizar((params.ciudad || "").trim());
  const conOfertas = !!(ciudad && params.ofertas && params.ofertas.total > 0 && params.ofertas.ofertas.length);
  const o = conOfertas ? frasesOfertas(ciudad, params.ofertas!) : null;
  const ultimo = params.vez === 2;

  const asunto = ultimo
    ? `${primerNombre ? `${primerNombre}, último` : "Último"} aviso: tu correo de BuscayCurra sigue sin confirmar`
    : `${primerNombre ? `${primerNombre}, te` : "Te"} falta confirmar tu correo para usar BuscayCurra`;

  const cuerpo = `
<p ${P}>Hola${primerNombre ? ` ${primerNombre}` : ""}:</p>
<p ${P}>${ultimo
    ? `Hace unos días te recordamos que te registraste en BuscayCurra el ${esc(params.fechaAlta)} y que te faltaba confirmar tu correo. Es normal que se pase: muchas veces cae en Promociones o en Spam.`
    : `Te registraste en BuscayCurra el ${esc(params.fechaAlta)}, pero no llegaste a confirmar tu correo, y sin eso no puedes usar BuscayCurra: ni crear tu CV ni enviarlo a las empresas.`}</p>
${o ? `<p ${P}>${o.texto}</p><ul style="margin:0 0 16px;padding-left:20px;">${params.ofertas!.ofertas
    .map((x) => `<li style="margin:0 0 6px;">${esc(x.titulo)}${x.empresa ? ` — ${esc(x.empresa)}` : ""}</li>`).join("")}</ul>` : ""}
<p ${P}><a href="${params.enlace}" ${ENLACE}>Confirmar mi correo y entrar →</a> Es un toque: entras directamente, sin escribir la contraseña.</p>
<p style="margin:0;">Un saludo,<br>Guzzi 🐛 y el equipo de BuscayCurra</p>`;

  return enviarCorreo(
    params.email,
    asunto,
    plantillaSencilla(cuerpo, ultimo
      ? "Es el último correo que te mandamos sobre esto. Si no fuiste tú quien se registró, no hagas nada: sin confirmar, la cuenta no se puede usar."
      : "Te lo recordaremos una sola vez más, dentro de unos días, y nada más. Si no fuiste tú quien se registró, no hagas nada: sin confirmar, la cuenta no se puede usar."),
    { puedeEsperar: true }
  );
}

// ─── Bienvenida que llegó tarde ──────────────────────────────────────────────

/**
 * Para quien se registró entre el 23 y el 29 sep 2026, cuando la bienvenida se
 * quedaba en un 401 (ver /api/auth/welcome): no recibieron este correo ni se
 * les activó el aviso de ofertas de su ciudad. Se les pide perdón, se les dice
 * qué se ha activado y cómo quitarlo, y se les da el paso que les falta.
 */
export async function sendBienvenidaAtrasadaEmail(params: {
  email: string;
  nombre: string;
  fechaAlta: string; // "25 de septiembre"
  ciudad?: string | null;
  alertaActivada: boolean;
  ofertas?: OfertasCiudad | null;
  paso?: { titulo: string; porQue: string; ruta: string; textoBoton: string } | null;
  bajaUrl?: string | null;
}): Promise<boolean> {
  const primerNombre = esc((params.nombre || "").trim().split(" ")[0]);
  // El nombre limpio del sitio ("Tudela" aunque escribiera "Tudela navarra").
  const ciudad = params.ofertas?.lugar || capitalizar((params.ciudad || "").trim());
  const conOfertas = !!(ciudad && params.ofertas && params.ofertas.total > 0 && params.ofertas.ofertas.length);
  const o = conOfertas ? frasesOfertas(ciudad, params.ofertas!) : null;

  const asunto = `${primerNombre ? `${primerNombre}, perdona` : "Perdona"} el retraso: ${
    params.alertaActivada && ciudad ? `ya tienes tus avisos de ofertas en ${ciudad}` : "tu bienvenida a BuscayCurra"
  }`;

  const cuerpo = `
<p ${P}>Hola${primerNombre ? ` ${primerNombre}` : ""}:</p>
<p ${P}>Te registraste en BuscayCurra el ${esc(params.fechaAlta)} y, por un fallo nuestro, no te llegó el correo de bienvenida${
    params.alertaActivada && ciudad ? ` ni se activó tu aviso de ofertas de ${esc(ciudad)}` : ""
  }. Ya está arreglado. Perdona.</p>
${params.alertaActivada && ciudad
    ? `<p ${P}>${conOfertas
        ? `Desde mañana te llegará un correo al día con las ofertas nuevas de ${esc(ciudad)}.`
        : `Esta semana no ha salido ninguna oferta en ${esc(ciudad)}: te escribiremos en cuanto salga alguna.`} Si no lo quieres, lo quitas con el enlace del final.</p>`
    : ""}
${o ? `<p ${P}>${o.texto}</p>${listaOfertas(params.ofertas!)}` : ""}
${params.paso
    ? `<p ${P}>Lo que te falta ahora: <strong>${esc(enFrase(params.paso.titulo))}</strong>. ${esc(params.paso.porQue)}</p>
<p ${P}><a href="https://buscaycurra.es${params.paso.ruta}" ${ENLACE}>${esc(params.paso.textoBoton)} →</a></p>`
    : `<p ${P}><a href="https://buscaycurra.es/app/bienvenida" ${ENLACE}>Entrar en BuscayCurra →</a></p>`}
<p style="margin:0;">Un saludo,<br>Guzzi 🐛 y el equipo de BuscayCurra</p>`;

  const pie = params.bajaUrl && params.alertaActivada
    ? `Te escribimos por tu cuenta en BuscayCurra. <a href="${params.bajaUrl}" style="color:#6b7280;">No quiero el aviso diario de ofertas</a>.`
    : "Te escribimos por tu cuenta en BuscayCurra.";

  return enviarCorreo(params.email, asunto, plantillaSencilla(cuerpo, pie), { bajaUrl: params.alertaActivada ? params.bajaUrl : null, puedeEsperar: true });
}

// ─── Resumen diario para Michel ──────────────────────────────────────────────

/**
 * Cada mañana, cuántas personas hay, cuántas han entrado y de dónde vienen
 * (23 oct 2026: "que me llegue al móvil, para no tener que encender el
 * ordenador"). Lo pide scripts/vps/resumen-diario.sh después del centinela.
 */
export async function sendResumenDiarioEmail(params: {
  destinos: string[];
  numeros: NumerosContador;
  /** "28 pasan, 4 fallan", del registro del centinela de hoy; null si no ha corrido. */
  centinela: { pasan: number; fallan: number } | null;
}): Promise<number> {
  const p = params.numeros.personas;
  const fila = (texto: string, valor: string | number) =>
    `<tr><td style="padding:4px 16px 4px 0;color:#4b5563;">${texto}</td><td style="padding:4px 0;font-weight:600;text-align:right;">${valor}</td></tr>`;
  const lista = (xs: Array<{ nombre: string; n: number }>) =>
    xs.length ? xs.map((x) => `${esc(x.nombre)} <strong>${x.n}</strong>`).join(" · ") : "todavía nada";
  const diaCorto = (dia: string) =>
    new Date(`${dia}T12:00:00Z`).toLocaleDateString("es-ES", { weekday: "short", day: "numeric", timeZone: "Europe/Madrid" });
  const fecha = new Date().toLocaleDateString("es-ES", { weekday: "long", day: "numeric", month: "long", timeZone: "Europe/Madrid" });

  const asunto = `BuscayCurra: ${p.reales} personas (+${p.ayer} ayer)`;
  const cuerpo = `
<p ${P}>Así va BuscayCurra hoy, ${esc(fecha)}:</p>
<table style="border-collapse:collapse;margin:0 0 20px;font-size:15px;">
${fila("Personas reales", p.reales)}
${fila("Altas de ayer", p.ayer)}
${fila("Altas de hoy, hasta ahora", p.hoy)}
${fila("Últimos 7 días", p.ultimos7)}
${fila("Últimos 30 días", p.ultimos30)}
${fila("Sin confirmar el correo", p.sinConfirmar)}
${fila("Han entrado esta semana", p.activas7)}
${fila("De pago", params.numeros.dePago ?? "no se pudo mirar")}
</table>
<p ${P}><strong>Altas de la última semana</strong><br>${p.porDia.slice(-7).map((d) => `${esc(diaCorto(d.dia))}: <strong>${d.altas}</strong>`).join(" · ")}</p>
<p ${P}><strong>Cómo llegan</strong> (altas de los últimos 30 días)<br>${lista(p.canales30)}</p>
<p ${P}><strong>Ciudades</strong> (todas las personas)<br>${lista(p.ciudades)}</p>
${params.centinela
    ? `<p ${P}>Centinela: ${params.centinela.pasan} de ${params.centinela.pasan + params.centinela.fallan} comprobaciones bien.${params.centinela.fallan ? " Los fallos te llegan en su propio correo." : ""}</p>`
    : ""}
<p ${P}><a href="https://buscaycurra.es/admin/metricas" ${ENLACE}>Abrir el panel completo →</a></p>`;
  const pie = "El canal de llegada se apunta desde el 23 oct 2026: lo de antes sale como «Sin dato». Te llega cada mañana por ser del equipo de BuscayCurra.";

  let enviados = 0;
  for (const to of params.destinos) {
    if (await enviarCorreo(to, asunto, plantillaSencilla(cuerpo, pie))) enviados++;
  }
  return enviados;
}

// ─── ¿Firmó usted esta carta? ────────────────────────────────────────────────

/**
 * A quien firmó una carta de recomendación que alguien ha subido (lib/referencias).
 * Una sola vez, de usted, y sin pedirle nada más que un clic. Abrir el enlace no
 * contesta nada: la página tiene los botones, porque los antivirus del correo
 * abren los enlaces solos.
 */
export async function sendReferenciaConfirmarEmail(params: {
  to: string;
  firmante: string;
  candidato: string;
  empresa: string;
  cargo: string;
  enlace: string;
}): Promise<boolean> {
  const quien = esc(params.candidato);
  const cuerpo = `
<p ${P}>Hola, ${esc(params.firmante)}:</p>
<p ${P}>${quien} ha subido a BuscayCurra, una web de búsqueda de empleo, una carta de recomendación firmada por usted como ${esc(params.cargo)} de ${esc(params.empresa)}, y nos ha dado esta dirección para que usted lo confirme.</p>
<p ${P}>¿La escribió usted? Puede verla y contestar con un clic:</p>
<p style="margin:0 0 20px;"><a href="${params.enlace}" style="display:inline-block;background:#16a34a;color:#ffffff;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px;">Ver la carta y contestar</a></p>
<p ${P}>Si confirma que es suya, las empresas que vean el perfil de ${quien} sabrán que la carta es auténtica. Si no la reconoce, no se enseñará.</p>
<p style="margin:0;">Un saludo,<br>El equipo de BuscayCurra</p>`;
  const pie = `Solo le escribimos esto una vez. Guardamos su nombre, su cargo, este correo y su respuesta mientras ${quien} tenga la carta en su perfil, y solo para esto. Si no sabe de qué se trata, no haga nada. Más información en <a href="https://buscaycurra.es/privacidad" style="color:#6b7280;">buscaycurra.es/privacidad</a>.`;
  return enviarCorreo(params.to, `${params.candidato} le pide que confirme su carta de recomendación`, plantillaSencilla(cuerpo, pie));
}

// ─── Empresas verificadas (lib/empresas/verificacion.ts) ─────────────────────

/** A Michel: una empresa nueva espera su visto bueno. Con dónde comprobarla. */
export async function sendAltaEmpresaAdminEmail(params: {
  to: string;
  razonSocial: string;
  nif: string;
  tipo: string;
  autorizacion: string | null;
  sectores: string;
  correoEmpresa: string;
  correoCuenta: string;
  web: string | null;
  enlacePanel: string;
  comprobar: { nombre: string; url: string }[];
}): Promise<boolean> {
  const fila = (k: string, v: string | null) => (v ? `<p style="margin:0 0 6px;"><strong>${esc(k)}:</strong> ${esc(v)}</p>` : "");
  const cuerpo = `
<p ${P}>Una empresa pide acceso a los candidatos:</p>
${fila("Razón social", params.razonSocial)}${fila("NIF", params.nif)}${fila("Tipo", params.tipo)}${fila("Número de autorización", params.autorizacion)}
${fila("Sectores", params.sectores)}${fila("Correo de la empresa (recibe el código)", params.correoEmpresa)}${fila("Cuenta", params.correoCuenta)}${fila("Web", params.web)}
<p ${P}>Dónde comprobarla:</p>
<ul style="margin:0 0 16px;padding-left:18px;">${params.comprobar.map((c) => `<li><a href="${c.url}">${esc(c.nombre)}</a></li>`).join("")}</ul>
<p style="margin:0 0 20px;"><a href="${params.enlacePanel}" style="display:inline-block;background:#16a34a;color:#ffffff;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px;">Revisar y aprobar</a></p>`;
  return enviarCorreo(params.to, `Empresa por verificar: ${params.razonSocial}`, plantillaSencilla(cuerpo, "Aviso interno de BuscayCurra."));
}

/** A la empresa: está aprobada, y este es su código para entrar a los candidatos. */
export async function sendCodigoEmpresaEmail(params: { to: string; razonSocial: string; codigo: string; enlace: string; dias: number }): Promise<boolean> {
  const cuerpo = `
<p ${P}>Hola:</p>
<p ${P}>Hemos verificado ${esc(params.razonSocial)} en BuscayCurra. Este es vuestro código para ver a los candidatos:</p>
<p style="margin:0 0 20px;font-size:28px;font-weight:800;letter-spacing:4px;font-family:monospace;">${esc(params.codigo)}</p>
<p style="margin:0 0 20px;"><a href="${params.enlace}" style="display:inline-block;background:#16a34a;color:#ffffff;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px;">Meter el código</a></p>
<p ${P}>Entrad con la cuenta con la que disteis de alta la empresa. El código vale ${params.dias} días y una sola vez; después, el resto de vuestro equipo entra con su propia cuenta desde «Tu equipo».</p>
<p style="margin:0;">Un saludo,<br>El equipo de BuscayCurra</p>`;
  const pie = "Os escribimos porque alguien dio de alta esta empresa en buscaycurra.es y puso este correo. Si no fuisteis vosotros, no hagáis nada: sin el código no se entra.";
  return enviarCorreo(params.to, `Vuestro código de empresa en BuscayCurra: ${params.codigo}`, plantillaSencilla(cuerpo, pie));
}

/** A quien dio de alta la empresa: no se ha podido verificar, y por qué. */
export async function sendRechazoEmpresaEmail(params: { to: string; razonSocial: string; motivo: string | null; enlace: string }): Promise<boolean> {
  const cuerpo = `
<p ${P}>Hola:</p>
<p ${P}>No hemos podido verificar ${esc(params.razonSocial)} con los datos que nos disteis.${params.motivo ? ` El motivo: ${esc(params.motivo)}` : ""}</p>
<p ${P}>Podéis corregirlos y volver a mandarlos aquí:</p>
<p style="margin:0 0 20px;"><a href="${params.enlace}" style="display:inline-block;background:#16a34a;color:#ffffff;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px;">Revisar los datos</a></p>
<p style="margin:0;">Un saludo,<br>El equipo de BuscayCurra</p>`;
  return enviarCorreo(params.to, "No hemos podido verificar vuestra empresa en BuscayCurra", plantillaSencilla(cuerpo, "Os escribimos porque disteis de alta una empresa en buscaycurra.es."));
}

// ─── Email para cambiar la contraseña ────────────────────────────────────────

/**
 * Lo mandamos nosotros, no Supabase: el de Supabase salía en inglés ("Reset
 * Your Password") y su enlace solo funcionaba en el mismo navegador donde se
 * pidió, así que abierto desde Gmail en el móvil decía "el enlace no es válido"
 * (auditoría del 3 oct 2026). `enlace` lleva el token_hash y vale en cualquier
 * navegador.
 */
export async function sendRecuperarContrasenaEmail(params: { email: string; nombre?: string | null; enlace: string }): Promise<boolean> {
  const primerNombre = esc((params.nombre || "").trim().split(" ")[0]);
  const cuerpo = `
<p ${P}>Hola${primerNombre ? ` ${primerNombre}` : ""}:</p>
<p ${P}>Has pedido cambiar la contraseña de tu cuenta de BuscayCurra. Pulsa aquí para elegir una nueva:</p>
<p style="margin:0 0 20px;"><a href="${params.enlace}" style="display:inline-block;background:#16a34a;color:#ffffff;font-weight:700;text-decoration:none;padding:12px 22px;border-radius:10px;">Cambiar mi contraseña</a></p>
<p ${P}>El enlace sirve una vez y caduca en una hora. Puedes abrirlo en el móvil o en el ordenador, donde te venga mejor.</p>
<p ${P}>Si no lo has pedido tú, no hagas nada: tu contraseña sigue siendo la misma.</p>
<p style="margin:0;">Un saludo,<br>Guzzi 🐛 y el equipo de BuscayCurra</p>`;
  const pie = "Te escribimos porque alguien pidió cambiar la contraseña de esta cuenta en buscaycurra.es.";
  return enviarCorreo(params.email, "Cambia tu contraseña de BuscayCurra", plantillaSencilla(cuerpo, pie));
}

// ─── Email de confirmación de pago ───────────────────────────────────────────

export async function sendPaymentConfirmationEmail(userEmail: string, plan: string, nombrePlan: string): Promise<void> {
  const header = headerGradient("✅", "¡Pago confirmado!", `Tu plan ${plan.charAt(0).toUpperCase() + plan.slice(1)} está activo`);

  const body = `
    <p style="margin:0 0 24px;color:#94a3b8;font-size:15px;line-height:1.7;">
      Tu suscripción ya está activa. Todas las funciones de tu plan están disponibles ahora mismo.
    </p>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f1520;border:1px solid rgba(34,197,94,0.15);border-radius:14px;margin-bottom:28px;">
      <tr><td style="padding:22px 24px;">
        <p style="margin:0 0 6px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;">Plan activado</p>
        <p style="margin:0;color:#22c55e;font-size:22px;font-weight:700;">${nombrePlan}</p>
      </td></tr>
    </table>

    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:8px;">
      ${infoRow("Estado", "✅ Activo y funcionando", "#22c55e")}
      ${infoRow("Renovación", "Automática mensual", "#94a3b8")}
      ${infoRow("Cancelación", "En cualquier momento desde Mi cuenta", "#94a3b8")}
    </table>

    ${ctaButton("Ir a BuscayCurra →", "https://buscaycurra.es/app/gusi")}

    <p style="margin:20px 0 0;text-align:center;color:#374151;font-size:12px;line-height:1.8;">
      Gestiona tu suscripción en <a href="https://buscaycurra.es/app/perfil" style="color:#22c55e;text-decoration:none;">Mi cuenta</a>
    </p>
  `;

  try {
    await sendEmail(userEmail, `✅ Plan ${plan.charAt(0).toUpperCase() + plan.slice(1)} activado — BuscayCurra`, baseTemplate(header, body));
  } catch (err) {
    console.error("[Resend] Error en confirmación de pago:", (err as Error).message);
  }
}

// ─── Email de CV enviado a empresa ───────────────────────────────────────────

export interface ConfirmacionEnvioParams {
  userEmail: string;
  userName: string;
  companyName: string;
  companyEmail?: string;
  jobTitle?: string;
  companyUrl?: string;
  sentAt?: Date;
}

export async function sendConfirmationEmail(
  userEmailOrParams: string | ConfirmacionEnvioParams,
  userName?: string,
  companyName?: string,
): Promise<void> {
  const p: ConfirmacionEnvioParams =
    typeof userEmailOrParams === "string"
      ? { userEmail: userEmailOrParams, userName: userName ?? "Usuario", companyName: companyName ?? "la empresa" }
      : userEmailOrParams;

  const fecha = (p.sentAt ?? new Date()).toLocaleDateString("es-ES", {
    weekday: "long", year: "numeric", month: "long", day: "numeric",
    hour: "2-digit", minute: "2-digit", timeZone: "Europe/Madrid",
  });

  const firstName = p.userName.split(" ")[0];
  const header = headerGradient("📨", "CV enviado con éxito", `Guzzi ha trabajado por ti, ${firstName}`);

  const body = `
    <p style="margin:0 0 24px;color:#94a3b8;font-size:15px;line-height:1.7;">
      Tu candidatura ha llegado a <strong style="color:#f1f5f9;">${p.companyName}</strong>.
      Guzzi generó una carta de presentación personalizada con IA y la envió en el momento óptimo.
    </p>

    <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:28px;">
      ${infoRow("Empresa", p.companyName)}
      ${p.jobTitle ? infoRow("Puesto", p.jobTitle) : ""}
      ${p.companyEmail ? infoRow("Enviado a", p.companyEmail, "#94a3b8") : ""}
      ${infoRow("Fecha", fecha, "#64748b")}
    </table>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f1520;border:1px solid #1e2538;border-radius:14px;margin-bottom:28px;">
      <tr><td style="padding:20px 24px;">
        <p style="margin:0 0 14px;color:#f1f5f9;font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.8px;">Qué incluyó Guzzi</p>
        <table width="100%" cellpadding="0" cellspacing="0">
          <tr><td style="padding:8px 0;color:#22c55e;font-size:13px;">✅ &nbsp;CV en PDF adjunto</td></tr>
          <tr><td style="padding:8px 0;color:#f59e0b;font-size:13px;">✅ &nbsp;Carta de presentación adaptada con IA</td></tr>
          <tr><td style="padding:8px 0;color:#a78bfa;font-size:13px;">✅ &nbsp;Enviado en el momento óptimo para RRHH</td></tr>
        </table>
      </td></tr>
    </table>

    ${ctaButton("Ver todos mis envíos →", "https://buscaycurra.es/app/empresas")}
  `;

  try {
    await sendEmail(
      p.userEmail,
      `📨 CV enviado a ${p.companyName} — BuscayCurra`,
      baseTemplate(header, body),
    );
  } catch (err) {
    console.error("[Resend] Error en confirmacion:", (err as Error).message);
  }
}

// ─── Email de CV a empresa (con adjunto) ─────────────────────────────────────

export interface CVEmailPayload {
  toEmail: string;
  toName?: string;
  fromName: string;
  fromEmail: string;
  subject: string;
  htmlBody: string;
  textBody?: string;
  cvBuffer?: Buffer;
  cvFileName?: string;
}

export interface SendResult {
  success: boolean;
  messageId?: string;
  error?: string;
}

export async function sendCVEmailSMTP(payload: CVEmailPayload): Promise<SendResult> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey || apiKey === "placeholder") {
    return { success: false, error: "RESEND_API_KEY no configurada" };
  }

  try {
    const body: Record<string, unknown> = {
      from: FROM_ADDRESS,
      reply_to: payload.fromEmail,
      to: [payload.toEmail],
      subject: payload.subject,
      html: payload.htmlBody,
      text: payload.textBody || payload.htmlBody.replace(/<[^>]*>/g, ""),
    };

    if (payload.cvBuffer) {
      body.attachments = [{
        filename: payload.cvFileName || "CV.pdf",
        content: payload.cvBuffer.toString("base64"),
      }];
    }

    const res = await fetch(RESEND_API_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(body),
    });

    if (!res.ok) {
      const err = await res.text();
      console.error("[Resend] Error enviando CV:", err);
      return { success: false, error: err };
    }

    const data = await res.json() as { id?: string };
    console.log("[Resend] CV enviado:", data.id);
    return { success: true, messageId: data.id };
  } catch (err) {
    const msg = (err as Error).message;
    console.error("[Resend] Error inesperado:", msg);
    return { success: false, error: msg };
  }
}

// ─── Email de alerta de empleo ────────────────────────────────────────────────

/**
 * El correo de las alertas de empleo.
 *
 * Revisado el 29 sep 2026: casi todas las alertas se crean al registrarse con la
 * ciudad y SIN palabra clave, así que el asunto llegaba como
 * `🔔 3 nuevas ofertas: "" — BuscayCurra` y el texto decía "tu alerta """. Además
 * decía "nuevas" también cuando eran ofertas activas de días anteriores (la
 * campanita ya lo distinguía) y metía prisa con "los mejores puestos se cubren
 * en horas", que no es un dato. Ahora dice lo que es y cuenta si salió.
 */
export async function sendJobAlertEmail(params: {
  userEmail: string;
  keyword: string;
  location?: string;
  total: number;
  ejemploTitle: string;
  ejemploCompany: string;
  ejemploCity?: string;
  /** true si no son nuevas sino ofertas activas que aún no había visto. */
  esInventario?: boolean;
  /** Enlace de baja de un clic (lib/alertas/baja.ts). */
  bajaUrl?: string | null;
  /**
   * El curso que piden para su oficio (lib/cursos/curso-para-puesto.ts). Va
   * dentro de este correo, no en uno aparte: así los cursos llegan a la gente
   * sin mandarle más correos. Lo decide y lo espacia quien llama.
   */
  curso?: { slug: string; nombre: string; obligatorio: boolean; puesto: string; plazas: number };
}): Promise<boolean> {
  const { userEmail, keyword, location, total, ejemploTitle, ejemploCompany, ejemploCity, esInventario, bajaUrl, curso } = params;
  const searchUrl = `https://buscaycurra.es/app/notificaciones`;

  const plural = total > 1;
  const clase = esInventario ? `activa${plural ? "s" : ""}` : `nueva${plural ? "s" : ""}`;
  const palabra = keyword?.trim();
  // "3 ofertas nuevas de camarero en Tudela" · "3 ofertas activas en Tudela"
  const queEs = `${total} oferta${plural ? "s" : ""} ${clase}${palabra ? ` de "${palabra}"` : ""}${location ? ` en ${location}` : ""}`;

  const header = headerGradient(
    "🔔",
    `${total} oferta${plural ? "s" : ""} ${clase} para ti`,
    [palabra ? `"${palabra}"` : "", location || ""].filter(Boolean).join(" · ") || "Tu alerta de empleo"
  );

  const body = `
    <p style="margin:0 0 20px;color:#94a3b8;font-size:15px;line-height:1.7;">
      Guzzi ha encontrado <strong style="color:#22c55e;">${queEs}</strong>${esInventario ? " que todavía no habías visto" : ""}.
    </p>

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f1520;border:1px solid rgba(34,197,94,0.15);border-radius:14px;margin-bottom:24px;">
      <tr><td style="padding:20px 24px;">
        <p style="margin:0 0 4px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;">Ejemplo</p>
        <p style="margin:0 0 4px;color:#f1f5f9;font-size:16px;font-weight:700;">${ejemploTitle}</p>
        <p style="margin:0;color:#64748b;font-size:13px;">${ejemploCompany}${ejemploCity ? ` · ${ejemploCity}` : ""}</p>
      </td></tr>
    </table>

    ${total > 1 ? `<p style="margin:0 0 20px;color:#64748b;font-size:13px;line-height:1.7;">Y ${total - 1} más en tus avisos.</p>` : ""}

    ${ctaButton("Ver todas las ofertas →", searchUrl)}

    ${curso ? `
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f1520;border:1px solid #2d3142;border-radius:14px;margin-top:24px;">
      <tr><td style="padding:18px 22px;">
        <p style="margin:0 0 6px;color:#f1f5f9;font-size:14px;font-weight:700;">🎓 ${curso.obligatorio ? "Para" : "Si buscas de"} ${escaparHtml(curso.puesto.toLowerCase())}${curso.obligatorio ? " te van a pedir" : ", te ayuda a destacar"}: ${escaparHtml(curso.nombre)}</p>
        <p style="margin:0 0 10px;color:#94a3b8;font-size:13px;line-height:1.6;">
          ${curso.obligatorio ? "Es obligatorio: sin él no te pueden contratar para ese puesto." : "No es obligatorio, pero marca la diferencia."}
          ${curso.plazas > 0 ? ` Hay <strong style="color:#22c55e;">${curso.plazas} plaza${curso.plazas > 1 ? "s" : ""} gratis con fecha</strong> para sacarlo.` : ""}
        </p>
        <a href="https://buscaycurra.es/cursos/${encodeURIComponent(curso.slug)}" style="color:#22c55e;font-size:13px;font-weight:600;text-decoration:none;">Ver dónde sacarlo gratis →</a>
      </td></tr>
    </table>` : ""}

    <p style="margin:20px 0 0;text-align:center;color:#64748b;font-size:11px;line-height:1.7;">
      Te llega porque tienes una alerta de ofertas en BuscayCurra.
      ${bajaUrl ? `<br><a href="${bajaUrl}" style="color:#94a3b8;text-decoration:underline;">Dejar de recibir estas alertas</a>` : ""}
    </p>
  `;

  return enviarCorreo(userEmail, `🔔 ${queEs} — BuscayCurra`, baseTemplate(header, body), { bajaUrl, puedeEsperar: true });
}

export function generarCartaHTML(
  candidato: string,
  empresa: string,
  puesto?: string,
  personalizadaIA?: string,
): string {
  const cuerpo = personalizadaIA || `
    <p>Estimado/a equipo de Recursos Humanos de ${empresa},</p>
    <p>Me dirijo a ustedes para expresar mi interés en formar parte de su equipo${puesto ? ` en el puesto de <strong>${puesto}</strong>` : ""}.</p>
    <p>Adjunto mi CV para su consideración.</p>
    <p>Atentamente,<br><strong>${candidato}</strong></p>
  `;

  return `
    <div style="font-family:Georgia,serif;max-width:600px;margin:0 auto;padding:40px;color:#333;line-height:1.6;">
      ${cuerpo}
      <hr style="border:none;border-top:1px solid #e0e0e0;margin:30px 0;" />
      <p style="font-size:11px;color:#999;">Enviado a través de BuscayCurra.es</p>
    </div>
  `;
}

/**
 * Aviso a quien se interesó por un curso: hay trabajo que lo pide.
 *
 * Es la pieza que une las dos mitades de la aplicación. Alguien entra buscando
 * "curso de carretillero", le preparamos la solicitud, y ahí se acababa todo:
 * se iba a inscribir y no volvíamos a saber de él. Esto le devuelve semanas
 * después el único motivo por el que se estaba formando — que hay empresas
 * pidiéndolo ahora mismo, y cuántas.
 *
 * No es un boletín. Solo sale cuando hay ofertas de verdad que piden ese curso,
 * y como mucho una vez cada dos semanas por curso y persona.
 */
/**
 * Un curso que encaja con lo que dice el CV (lib/cursos/sugerencia-cv.ts).
 * El texto lleva palabras del propio CV (puesto, empresa): va escapado.
 */
/**
 * Una empresa nos ha mandado una oferta (/empresas/publicar). Le llega al
 * equipo con todo lo que escribió, para revisarla y contestarle.
 */
export async function sendOfertaEmpresaAvisoEmail(params: {
  adminEmail: string;
  id: string;
  empresa: string;
  emailEmpresa: string;
  webEmpresa: string | null;
  titulo: string;
  sector: string | null;
  ciudad: string;
  jornada: string | null;
  salario: string | null;
  descripcion: string | null;
  requisitos: string | null;
}): Promise<boolean> {
  const fila = (k: string, v: string | null) => v
    ? `<tr><td style="padding:4px 12px 4px 0;color:#94a3b8;font-size:13px;vertical-align:top;">${k}</td><td style="padding:4px 0;color:#f1f5f9;font-size:13px;white-space:pre-wrap;">${escaparHtml(v)}</td></tr>`
    : "";
  const header = headerGradient("🏢", "Una empresa nos ha mandado una oferta", escaparHtml(`${params.titulo} · ${params.empresa}`));
  const body = `
    <table style="width:100%;border-collapse:collapse;margin:0 0 20px;">
      ${fila("Empresa", params.empresa)}${fila("Correo", params.emailEmpresa)}${fila("Web", params.webEmpresa)}
      ${fila("Puesto", params.titulo)}${fila("Sector", params.sector)}${fila("Ciudad", params.ciudad)}
      ${fila("Jornada", params.jornada)}${fila("Salario", params.salario)}
      ${fila("Descripción", params.descripcion)}${fila("Requisitos", params.requisitos)}
    </table>
    <p style="margin:0;color:#64748b;font-size:12px;line-height:1.7;">
      Está guardada como pendiente (oferta_empresa n.º ${escaparHtml(String(params.id))}). A la empresa se le ha dicho
      que la revisamos y le contestamos a ${escaparHtml(params.emailEmpresa)}.
    </p>
  `;
  return enviarCorreo(params.adminEmail, `🏢 Oferta de empresa: ${params.titulo} — ${params.empresa}`, baseTemplate(header, body));
}

export async function sendCursoSugerenciaEmail(params: {
  userEmail: string;
  titulo: string;
  mensaje: string;
  cursoNombre: string;
  /** La plaza concreta o, si no hay, la ficha del curso. */
  destinoUrl: string;
  conPlaza: boolean;
  /** Ya trabaja de ello: el aviso es sobre acreditar su experiencia. */
  viaExperiencia?: boolean;
  bajaUrl?: string | null;
}): Promise<boolean> {
  const header = headerGradient("🎓", params.viaExperiencia ? "Tu experiencia puede valer un título" : "Un curso que encaja con tu CV", escaparHtml(params.cursoNombre));
  const body = `
    <p style="margin:0 0 24px;color:#cbd5e1;font-size:15px;line-height:1.7;">${escaparHtml(params.mensaje)}</p>
    ${ctaButton(params.viaExperiencia ? "Ver cómo se hace →" : params.conPlaza ? "Ver la plaza →" : "Ver dónde sacarlo →", params.destinoUrl)}
    <p style="margin:24px 0 0;text-align:center;color:#64748b;font-size:11px;line-height:1.7;">
      Te llega porque tienes tu CV en BuscayCurra. Como mucho, una sugerencia cada dos semanas.
      ${params.bajaUrl ? `<br><a href="${params.bajaUrl}" style="color:#94a3b8;text-decoration:underline;">No quiero sugerencias de cursos</a>` : ""}
    </p>
  `;
  return enviarCorreo(
    params.userEmail,
    `🎓 ${params.titulo} — BuscayCurra`,
    baseTemplate(header, body),
    { bajaUrl: params.bajaUrl ?? null, puedeEsperar: true }
  );
}

/**
 * "Tu carné caduca en 3 meses": a quien guardó su carné en Mis cursos y pidió
 * que le avisáramos (lib/cursos/carnes.ts). Dos avisos por carné como mucho.
 */
export async function sendCarneCaducaEmail(params: {
  userEmail: string;
  /** "carné de carretillero", "TIP de vigilante de seguridad"… ya en minúscula de frase. */
  carne: string;
  /** "en 3 meses", "en 1 mes", "en 12 días". */
  queda: string;
  /** "12 de enero de 2027" */
  fecha: string;
  destinoUrl: string;
  bajaUrl?: string | null;
}): Promise<boolean> {
  const header = headerGradient("🔔", `Tu ${escaparHtml(params.carne)} caduca ${escaparHtml(params.queda)}`, `El ${escaparHtml(params.fecha)}`);
  const body = `
    <p style="margin:0 0 24px;color:#cbd5e1;font-size:15px;line-height:1.7;">
      Renovarlo a tiempo es mucho más fácil que hacerlo con prisas. En la ficha tienes qué hay que hacer,
      qué papeles te piden y dónde se hace.
    </p>
    ${ctaButton("Ver cómo se renueva →", params.destinoUrl)}
    <p style="margin:24px 0 0;text-align:center;color:#64748b;font-size:11px;line-height:1.7;">
      Te llega porque guardaste este carné en BuscayCurra y pediste que te avisáramos antes de que caducara.
      ${params.bajaUrl ? `<br><a href="${params.bajaUrl}" style="color:#94a3b8;text-decoration:underline;">No quiero más avisos de caducidad</a>` : ""}
    </p>
  `;
  return enviarCorreo(
    params.userEmail,
    `🔔 Tu ${params.carne} caduca ${params.queda} — BuscayCurra`,
    baseTemplate(header, body),
    { bajaUrl: params.bajaUrl ?? null, puedeEsperar: true }
  );
}

export async function sendCursoAlertaEmail(params: {
  userEmail: string;
  cursoNombre: string;
  cursoSlug: string;
  total: number;
  ejemploTitle: string;
  ejemploCompany: string;
  ejemploCity?: string;
  obligatorio: boolean;
  /** Las ofertas que se anuncian, no un buscador vacío. */
  ofertasUrl?: string;
  /** Plazas gratis con fecha de ese curso (curso_plaza). 0 = no se menciona. */
  plazas?: number;
  bajaUrl?: string | null;
}): Promise<boolean> {
  const { userEmail, cursoNombre, cursoSlug, total, ejemploTitle, ejemploCompany, ejemploCity, obligatorio } = params;
  const plazas = params.plazas ?? 0;

  const header = headerGradient(
    "🎓",
    `${cuantasOfertas(total)} que pide${total > 1 ? "n" : ""} tu curso`,
    cursoNombre
  );

  const body = `
    <p style="margin:0 0 20px;color:#94a3b8;font-size:15px;line-height:1.7;">
      Te interesaste por <strong style="color:#f1f5f9;">${cursoNombre}</strong>.
      Ahora mismo hay <strong style="color:#22c55e;">${cuantasOfertas(total).toLowerCase()}</strong>
      de puestos que lo piden.
    </p>

    ${obligatorio ? `
    <p style="margin:0 0 20px;color:#f59e0b;font-size:13px;line-height:1.7;">
      Recuerda que este es obligatorio: sin él no te pueden contratar para ese puesto.
    </p>` : ""}

    <table width="100%" cellpadding="0" cellspacing="0" style="background:#0f1520;border:1px solid rgba(34,197,94,0.15);border-radius:14px;margin-bottom:24px;">
      <tr><td style="padding:20px 24px;">
        <p style="margin:0 0 4px;color:#6b7280;font-size:11px;text-transform:uppercase;letter-spacing:0.8px;">Por ejemplo</p>
        <p style="margin:0 0 4px;color:#f1f5f9;font-size:16px;font-weight:700;">${ejemploTitle}</p>
        <p style="margin:0;color:#64748b;font-size:13px;">${ejemploCompany}${ejemploCity ? ` · ${ejemploCity}` : ""}</p>
      </td></tr>
    </table>

    ${ctaButton("Ver las ofertas →", params.ofertasUrl || "https://buscaycurra.es/app/buscar")}

    ${plazas > 0 ? `
    <p style="margin:20px 0 0;color:#94a3b8;font-size:14px;line-height:1.7;text-align:center;">
      ¿Aún no lo tienes? Hay <strong style="color:#22c55e;">${plazas} plaza${plazas > 1 ? "s" : ""} gratis con fecha</strong>
      para sacarlo.<br>
      <a href="https://buscaycurra.es/cursos/plazas?ficha=${encodeURIComponent(cursoSlug)}" style="color:#22c55e;text-decoration:none;">Ver las plazas →</a>
    </p>` : `
    <p style="margin:20px 0 0;text-align:center;color:#374151;font-size:11px;">
      ¿Aún no lo has sacado? <a href="https://buscaycurra.es/cursos/${cursoSlug}" style="color:#22c55e;text-decoration:none;">Vuelve a la ficha del curso</a>
    </p>`}

    <p style="margin:24px 0 0;text-align:center;color:#64748b;font-size:11px;line-height:1.7;">
      Te llega porque activaste el aviso de este curso. Como mucho, uno cada dos semanas.
      ${params.bajaUrl ? `<br><a href="${params.bajaUrl}" style="color:#94a3b8;text-decoration:underline;">Apagar este aviso</a>` : ""}
    </p>
  `;

  // Puede esperar: si hoy queda poco cupo de Resend, sale en la siguiente
  // pasada en vez de quitarle sitio a una confirmación de registro.
  return enviarCorreo(
    userEmail,
    `🎓 ${cuantasOfertas(total)} ${total > 1 ? "piden" : "pide"} ${cursoNombre} — BuscayCurra`,
    baseTemplate(header, body),
    { bajaUrl: params.bajaUrl ?? null, puedeEsperar: true }
  );
}
