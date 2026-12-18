/**
 * POST /api/marketing/semana-gratis — «Prueba Esencial 7 días gratis» a quien
 * está en el plan gratis (18 dic 2026, Michel).
 *
 * REGLAS
 *  - UNA SOLA VEZ por persona: la marca es una fila en `notificaciones` con
 *    tipo "promo_semana_gratis", escrita DESPUÉS de que Resend confirme. La
 *    misma fila sale como aviso dentro de la app y lleva a /precios.
 *  - Solo correos verificados, con al menos 3 días de alta, plan efectivo gratis y personas reales: fuera
 *    las cuentas de prueba (lib/metricas/personas.ts) y las de empresa, que no
 *    buscan trabajo.
 *  - Fuera quien ya tuvo un plan de pago (tiene cliente en Stripe o plan de
 *    Apple): a esa gente la prueba no le toca y el correo le prometería algo falso.
 *  - `?probar=1` dice a quién se mandaría sin mandar nada; `?muestra=correo`
 *    manda una copia a esa dirección sin tocar a nadie.
 *
 * Lo lanza el crontab del VPS (scripts/vps/semana-gratis.sh) de lunes a viernes
 * a las 10 de Madrid, que es cuando se leen los correos.
 */
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { secretIguales } from "@/lib/secret-compare";
import { sendSemanaGratisEmail } from "@/lib/email/smtp-sender";
import { correoVerificado } from "@/lib/auth/correo-verificado";
import { esCuentaDePrueba } from "@/lib/metricas/personas";
import { getPlanEfectivo, DIAS_PRUEBA, LIMITS } from "@/lib/plan-limits";
import { ESTADOS_QUE_GASTAN_CUOTA } from "@/lib/cv-sender/rate-limiter";
import { getPool } from "@/lib/db";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const TIPO = "promo_semana_gratis";
/** Tope por pasada: si algo va mal, que no se estropee con todos a la vez. */
const MAX_POR_PASADA = 150;
/** A los recién llegados, no el primer día: ese les toca el de terminar el alta. */
const DIAS_DESDE_ALTA = 3;

export async function POST(request: NextRequest) {
  const secreto = request.headers.get("x-admin-secret");
  if (!secreto || !process.env.ADMIN_SECRET || !secretIguales(secreto, process.env.ADMIN_SECRET)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const parametros = new URL(request.url).searchParams;

  const muestra = parametros.get("muestra");
  if (muestra) {
    const salio = await sendSemanaGratisEmail({
      email: muestra, nombre: parametros.get("nombre") || "", enviados: Number(parametros.get("enviados") || 0),
    });
    return NextResponse.json({ ok: salio, muestra: true });
  }
  const soloProbar = parametros.get("probar") === "1";

  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);

    // ── 1. Personas reales con el correo verificado ───────────────────────
    const personas: Array<{ id: string; email: string }> = [];
    for (let pagina = 1; pagina <= 50; pagina++) {
      const { data, error } = await sb.auth.admin.listUsers({ page: pagina, perPage: 200 });
      if (error) throw new Error(error.message);
      const usuarios = data.users || [];
      for (const u of usuarios) {
        const dias = (Date.now() - new Date(u.created_at).getTime()) / 86400000;
        if (u.email && correoVerificado(u) && !esCuentaDePrueba(u.email) && dias >= DIAS_DESDE_ALTA) personas.push({ id: u.id, email: u.email });
      }
      if (usuarios.length < 200) break;
    }
    if (!personas.length) return NextResponse.json({ ok: true, enviados: 0, motivo: "nadie" });
    const ids = personas.map((p) => p.id);

    // ── 2. Plan gratis y nunca de pago ────────────────────────────────────
    const perfiles = new Map<string, { nombre: string; libre: boolean }>();
    for (let i = 0; i < ids.length; i += 300) {
      const { data } = await sb.from("profiles")
        .select("id, full_name, nombre, plan, subscription_status, stripe_customer_id, plan_source")
        .in("id", ids.slice(i, i + 300));
      for (const p of data || []) {
        const libre = getPlanEfectivo(p.plan, p.subscription_status) === "free" && !p.stripe_customer_id && p.plan_source !== "revenuecat";
        perfiles.set(p.id, { nombre: p.full_name || p.nombre || "", libre });
      }
    }

    // ── 3. Fuera empresas y quien ya recibió este correo ──────────────────
    const empresas = new Set<string>();
    const correosEmpresa = new Set<string>();
    try {
      const pool = getPool();
      const v = await pool.query<{ user_id: string }>("SELECT user_id FROM empresa_verificacion WHERE user_id = ANY($1)", [ids]);
      v.rows.forEach((r) => empresas.add(r.user_id));
      const m = await pool.query<{ email: string; empresa_id: string }>("SELECT email, empresa_id FROM empresa_miembro");
      m.rows.forEach((r) => { correosEmpresa.add(r.email.toLowerCase()); empresas.add(r.empresa_id); });
    } catch (e) {
      // Sin saber quién es empresa, no se manda nada: mejor un día tarde que a quien no toca.
      throw new Error(`no se pudo leer las empresas: ${(e as Error).message}`);
    }
    const { data: yaAvisados } = await sb.from("notificaciones").select("user_id").eq("tipo", TIPO);
    const avisados = new Set((yaAvisados || []).map((n: { user_id: string }) => n.user_id));

    const aAvisar = personas
      .filter((p) => perfiles.get(p.id)?.libre && !empresas.has(p.id) && !correosEmpresa.has(p.email.toLowerCase()) && !avisados.has(p.id))
      .slice(0, MAX_POR_PASADA);

    // Cuántos CVs ha mandado cada uno, para contárselo en el correo.
    const enviados = new Map<string, number>();
    for (const p of aAvisar) {
      const { count } = await sb.from("cv_sends").select("*", { count: "exact", head: true })
        .eq("user_id", p.id).in("status", ESTADOS_QUE_GASTAN_CUOTA as unknown as string[]);
      enviados.set(p.id, count || 0);
    }

    if (soloProbar) {
      return NextResponse.json({
        ok: true, probar: true, personas: personas.length, yaAvisados: avisados.size, seAvisaria: aAvisar.length,
        detalle: aAvisar.slice(0, 30).map((p) => ({ correo: p.email.replace(/^(.).*(@.*)$/, "$1***$2"), enviados: enviados.get(p.id) })),
      });
    }

    // ── 4. Enviar, y anotar SOLO lo que salió ─────────────────────────────
    let enviadosOk = 0;
    let fallidos = 0;
    for (const p of aAvisar) {
      const salio = await sendSemanaGratisEmail({ email: p.email, nombre: perfiles.get(p.id)?.nombre || "", enviados: enviados.get(p.id) || 0 });
      if (!salio) { fallidos++; continue; }
      enviadosOk++;
      // Sin la marca, mañana se le volvería a mandar: si no se puede anotar, se para la tanda.
      const { error: errorMarca } = await sb.from("notificaciones").insert({
        user_id: p.id,
        tipo: TIPO,
        titulo: `Prueba Esencial ${DIAS_PRUEBA} días gratis`,
        mensaje: `${LIMITS.esencial.enviosCVDia} envíos de CV al día y la carta a tu gusto. Si cancelas antes, no pagas nada.`,
        datos: { ruta: "/precios?plan=esencial" },
        leida: false,
      });
      if (errorMarca) throw new Error(`no se pudo anotar el aviso (${errorMarca.message}); tanda parada tras ${enviadosOk}`);
    }
    console.log(`[semana-gratis] ${enviadosOk} enviados, ${fallidos} fallidos de ${aAvisar.length}`);
    return NextResponse.json({ ok: true, enviados: enviadosOk, fallidos, candidatos: aAvisar.length });
  } catch (error) {
    console.error("[marketing/semana-gratis]", (error as Error).message);
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
