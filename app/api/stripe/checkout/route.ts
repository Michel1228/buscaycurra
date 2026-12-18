/**
 * app/api/stripe/checkout/route.ts — Crea sesión de pago con Stripe
 */

import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";
import { getStripe, PLANES } from "@/lib/stripe";
import { correoSinVerificar } from "@/lib/auth-server";
import { DIAS_PRUEBA, PLANES_CON_PRUEBA } from "@/lib/plan-limits";

export async function POST(request: NextRequest) {
  const sinVerificar = await correoSinVerificar(request);
  if (sinVerificar) return sinVerificar;
  const supabase = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!
  );
  const supabaseAdmin = createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );

  try {
    const authHeader = request.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) {
      return NextResponse.json({ error: "No autorizado." }, { status: 401 });
    }

    const token = authHeader.slice(7);
    const { data: { user }, error: authError } = await supabase.auth.getUser(token);
    if (authError || !user) {
      return NextResponse.json({ error: "Sesión no válida." }, { status: 401 });
    }

    const body = await request.json() as { plan?: string };
    const plan = body.plan;

    // "basico" fuera: es un precio antiguo de 4,99 EUR que se retiro porque
    // 2,99 funcionaba mucho mejor para vender. Seguia ACTIVO en Stripe
    // (comprobado: price_1TPlRk... unit_amount 499, livemode true) y con los
    // mismos limites que Esencial, asi que quien llegase por un enlace viejo
    // pagaba dos euros de mas por lo mismo. Se deja de aceptar aqui; el precio
    // hay que archivarlo tambien en el panel de Stripe.
    if (plan !== "esencial" && plan !== "pro" && plan !== "empresa") {
      return NextResponse.json({ error: "Plan no válido." }, { status: 400 });
    }

    // ⛔ Bloquear suscripción duplicada — si ya tiene plan activo, no permitir comprar otra vez
    const { data: perfil } = await supabaseAdmin
      .from("profiles")
      .select("plan, subscription_status, stripe_customer_id")
      .eq("id", user.id)
      .single();

    if (perfil?.subscription_status === "active" && perfil?.plan !== "free") {
      return NextResponse.json({ error: "Ya tienes un plan activo." }, { status: 409 });
    }

    // ⛔ Verificar suscripción activa en Stripe API (source of truth)
    // De paso se mira si ya tuvo alguna: la semana gratis es solo la primera vez.
    let yaTuvoSuscripcion = false;
    if (perfil?.stripe_customer_id) {
      try {
        const suscripciones = await getStripe().subscriptions.list({
          customer: perfil.stripe_customer_id as string,
          status: "all",
          limit: 10,
        });
        yaTuvoSuscripcion = suscripciones.data.length > 0;
        if (suscripciones.data.some((s) => s.status === "active" || s.status === "trialing")) {
          return NextResponse.json(
            { error: "Ya tienes una suscripción activa en Stripe. Gestiona tu plan desde tu perfil." },
            { status: 409 }
          );
        }
      } catch (stripeErr) {
        // Sin saber si ya la tuvo, no se regala la semana.
        yaTuvoSuscripcion = true;
        // Si falla Stripe, permitimos continuar (mejor falso negativo que bloquear pagos)
        console.error("[stripe/checkout] Error verificando Stripe:", (stripeErr as Error).message);
      }
    }

    // Sin rama para "basico": ese precio ya no se acepta arriba.
    const priceId =
      plan === "esencial" ? PLANES.ESENCIAL :
      plan === "pro" ? PLANES.PRO :
      PLANES.EMPRESA;

    const conPrueba = (PLANES_CON_PRUEBA as readonly string[]).includes(plan) && !yaTuvoSuscripcion;

    const baseUrl =
      process.env.NEXT_PUBLIC_SITE_URL ??
      `${request.nextUrl.protocol}//${request.nextUrl.host}`;

    const session = await getStripe().checkout.sessions.create({
      mode: "subscription",
      payment_method_types: ["card"],
      line_items: [{ price: priceId, quantity: 1 }],
      success_url: `${baseUrl}/app/pago-exitoso?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/precios`,
      metadata: { userId: user.id, plan },
      // Reutilizar el Customer existente si ya lo tenemos (evita duplicar clientes
      // en Stripe en cada compra). Solo si no hay customer usamos customer_email.
      ...(perfil?.stripe_customer_id
        ? { customer: perfil.stripe_customer_id as string }
        : user.email
          ? { customer_email: user.email }
          : {}),
      // Semana gratis en Esencial y Pro, solo la primera vez (lib/plan-limits.ts).
      // Si en la prueba quita la tarjeta, la suscripción se cancela al acabar y no se cobra nada.
      ...(conPrueba ? { subscription_data: {
        trial_period_days: DIAS_PRUEBA,
        trial_settings: { end_behavior: { missing_payment_method: "cancel" as const } },
      } } : {}),
    });

    return NextResponse.json({ url: session.url });
  } catch (error) {
    console.error("[stripe/checkout]", (error as Error).message);
    return NextResponse.json({ error: "No se pudo crear la sesión de pago." }, { status: 500 });
  }
}
