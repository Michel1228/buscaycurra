/**
 * POST /api/marketing/fin-prueba — Aviso antes del primer cobro (18 dic 2026).
 *
 * A quien tiene la semana gratis de Esencial o Pro en la web (Stripe) y le
 * quedan menos de 3 días: «Oye, tu prueba acaba el …», con lo que ha hecho
 * en estos días, lo que conserva si sigue y cómo cancelar sin pagar.
 *
 * Se lanza de lunes a viernes a las 10 de Madrid (scripts/vps/fin-prueba.sh);
 * con la ventana de 3 días, el viernes cubre las pruebas que acaban el fin de
 * semana o el lunes a primera hora. UNA VEZ por suscripción: la marca es una
 * fila en `notificaciones` con tipo "aviso_fin_prueba" y el id de la
 * suscripción, escrita después de que Resend confirme.
 *
 * Las pruebas del iPhone las lleva Apple, que avisa por su cuenta.
 */
import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { secretIguales } from "@/lib/secret-compare";
import { sendFinPruebaEmail } from "@/lib/email/smtp-sender";
import { getStripe, getPlanFromPriceId } from "@/lib/stripe";
import { ESTADOS_QUE_GASTAN_CUOTA } from "@/lib/cv-sender/rate-limiter";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

const TIPO = "aviso_fin_prueba";
const VENTANA_MS = 3 * 86400000;

export async function POST(request: NextRequest) {
  const secreto = request.headers.get("x-admin-secret");
  if (!secreto || !process.env.ADMIN_SECRET || !secretIguales(secreto, process.env.ADMIN_SECRET)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  const parametros = new URL(request.url).searchParams;

  const muestra = parametros.get("muestra");
  if (muestra) {
    const salio = await sendFinPruebaEmail({
      email: muestra, nombre: parametros.get("nombre") || "", plan: parametros.get("plan") === "pro" ? "pro" : "esencial",
      finPrueba: new Date(Date.now() + 2 * 86400000), enviados: Number(parametros.get("enviados") || 0),
    });
    return NextResponse.json({ ok: salio, muestra: true });
  }
  const soloProbar = parametros.get("probar") === "1";

  try {
    const sb = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SERVICE_ROLE_KEY!);
    const ahora = Date.now();

    // ── 1. Pruebas que acaban en los próximos 3 días ──────────────────────
    const pruebas: Array<{ sub: string; customer: string; plan: "esencial" | "pro"; fin: Date; inicio: Date }> = [];
    for await (const s of getStripe().subscriptions.list({ status: "trialing", limit: 100 })) {
      if (!s.trial_end) continue;
      const fin = s.trial_end * 1000;
      if (fin < ahora || fin - ahora > VENTANA_MS) continue;
      const plan = getPlanFromPriceId(s.items.data[0]?.price.id || "");
      if (plan !== "esencial" && plan !== "pro") continue;
      // Quien ya canceló durante la prueba no va a pagar: no se le avisa de un cobro que no habrá.
      if (s.cancel_at_period_end || s.cancel_at) continue;
      pruebas.push({ sub: s.id, customer: s.customer as string, plan, fin: new Date(fin), inicio: new Date((s.trial_start || s.created) * 1000) });
    }
    if (!pruebas.length) return NextResponse.json({ ok: true, enviados: 0, motivo: "ninguna prueba acaba pronto" });

    // ── 2. Quién es cada una y si ya se le avisó ──────────────────────────
    const { data: perfiles } = await sb.from("profiles")
      .select("id, full_name, nombre, stripe_customer_id")
      .in("stripe_customer_id", pruebas.map((p) => p.customer));
    const porCliente = new Map((perfiles || []).map((p) => [p.stripe_customer_id as string, p]));
    const { data: yaAvisados } = await sb.from("notificaciones").select("datos").eq("tipo", TIPO);
    const subsAvisadas = new Set((yaAvisados || []).map((n: { datos: { sub?: string } | null }) => n.datos?.sub).filter(Boolean));

    const aAvisar = pruebas.filter((p) => porCliente.has(p.customer) && !subsAvisadas.has(p.sub));
    if (soloProbar) {
      return NextResponse.json({ ok: true, probar: true, pruebas: pruebas.length, seAvisaria: aAvisar.length,
        detalle: aAvisar.map((p) => ({ plan: p.plan, acaba: p.fin.toISOString() })) });
    }

    // ── 3. Enviar, y anotar SOLO lo que salió ─────────────────────────────
    let enviados = 0;
    let fallidos = 0;
    for (const p of aAvisar) {
      const perfil = porCliente.get(p.customer)!;
      const { data: u } = await sb.auth.admin.getUserById(perfil.id);
      if (!u?.user?.email) { fallidos++; continue; }
      const { count } = await sb.from("cv_sends").select("*", { count: "exact", head: true })
        .eq("user_id", perfil.id).in("status", ESTADOS_QUE_GASTAN_CUOTA as unknown as string[])
        .gte("created_at", p.inicio.toISOString());
      const salio = await sendFinPruebaEmail({
        email: u.user.email, nombre: perfil.full_name || perfil.nombre || "", plan: p.plan, finPrueba: p.fin, enviados: count || 0,
      });
      if (!salio) { fallidos++; continue; }
      enviados++;
      // Sin la marca, mañana se le volvería a mandar: si no se puede anotar, se para la tanda.
      const { error: errorMarca } = await sb.from("notificaciones").insert({
        user_id: perfil.id,
        tipo: TIPO,
        titulo: "Tu semana gratis acaba pronto",
        mensaje: "Si sigues, no tienes que hacer nada. Si prefieres dejarlo, cancélalo antes y no pagas.",
        datos: { ruta: "/app/perfil?tab=plan", sub: p.sub },
        leida: false,
      });
      if (errorMarca) throw new Error(`no se pudo anotar el aviso (${errorMarca.message}); tanda parada tras ${enviados}`);
    }
    console.log(`[fin-prueba] ${enviados} enviados, ${fallidos} fallidos de ${aAvisar.length}`);
    return NextResponse.json({ ok: true, enviados, fallidos, candidatos: aAvisar.length });
  } catch (error) {
    console.error("[marketing/fin-prueba]", (error as Error).message);
    return NextResponse.json({ error: (error as Error).message }, { status: 500 });
  }
}
