/**
 * lib/guzzi-limits.ts — Verificación de límites para el chat de Guzzi
 * 
 * Se llama desde la API route de Guzzi antes de procesar cualquier mensaje.
 * Verifica:
 * 1. Que el usuario tiene un plan que permite Guzzi
 * 2. Que no ha superado el límite diario de consultas
 * 3. Registra la consulta
 */

import { createClient } from "@supabase/supabase-js";
import { canUseGuzzi, getPlanLimits, getPlanEfectivo, LIMITS } from "./plan-limits";
import { trackGuzziQuery } from "./usage-tracker";

function getSupabase() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!
  );
}

interface GuzziCheckResult {
  allowed: boolean;
  plan: string;
  planName: string;
  guzziModel: string;
  remaining: number;
  errorMessage?: string;
  /** Tope del plan gratis: el chat enseña las ventajas de Esencial (17 dic 2026). */
  ventajas?: "guzzi";
  /** Frase corta que va encima de esas ventajas. */
  aviso?: string;
}

/**
 * Verifica si un usuario puede usar Guzzi y registra la consulta.
 * Debe llamarse ANTES de procesar el mensaje.
 */
export async function checkGuzziAccess(userId: string): Promise<GuzziCheckResult> {
  // Obtener el plan del usuario
  const { data: profile } = await getSupabase()
    .from("profiles")
    .select("plan, subscription_status")
    .eq("id", userId)
    .single();

  // Si no existe perfil, crearlo con plan free
  if (!profile) {
    await getSupabase()
      .from("profiles")
      .insert({ id: userId, plan: "free" });
  }

  // El estado de la suscripcion MANDA sobre el plan guardado. Se leia desde
  // siempre en la consulta de arriba y no se usaba para nada: habia cuentas
  // con plan "empresa" y subscription_status "inactive" con Guzzi ilimitado.
  const plan = getPlanEfectivo(profile?.plan, profile?.subscription_status);
  const limits = getPlanLimits(plan);

  // Verificar si el plan permite Guzzi
  if (!canUseGuzzi(plan)) {
    return {
      allowed: false,
      plan,
      planName: limits.name,
      guzziModel: "none",
      remaining: 0,
      errorMessage: `🧠 Guzzi requiere un plan de pago. Contrata Esencial desde 2,99€/mes en /app/perfil`,
    };
  }

  // Trackear y verificar límite
  const { allowed, remaining } = await trackGuzziQuery(userId, plan);

  if (!allowed) {
    if (plan === "free") {
      return {
        allowed: false,
        plan,
        planName: limits.name,
        guzziModel: limits.guzziModel,
        remaining: 0,
        ventajas: "guzzi",
        aviso: `🐛 ¡Has usado tus ${limits.guzziMaxConsultasDia} consultas gratis de hoy! Mañana se recargan y seguimos.`,
        errorMessage: `🐛 ¡Has usado tus ${limits.guzziMaxConsultasDia} consultas gratis de hoy!\n\nMañana se recargan y seguimos. Y si quieres a Guzzi sin freno, con el plan Esencial (2,99€/mes) tienes:\n\n✅ ${LIMITS.esencial.guzziMaxConsultasDia} consultas/día\n✅ ${LIMITS.esencial.enviosCVDia} envíos de CV/día\n✅ Carta escrita con IA para cada empresa\n✅ ${LIMITS.esencial.cvConIAGratis} CVs mejorados con IA\n\n👉 Ve a /app/perfil para activarlo.`,
      };
    }
    return {
      allowed: false,
      plan,
      planName: limits.name,
      guzziModel: limits.guzziModel,
      remaining: 0,
      errorMessage: `🧠 ¡Has estrujado a Guzzi a tope hoy! ${limits.guzziMaxConsultasDia} consultas con el plan ${limits.name}. Mañana se resetea y seguimos. Sube a Pro para 100 consultas/día. 🚀`,
    };
  }

  return {
    allowed: true,
    plan,
    planName: limits.name,
    guzziModel: limits.guzziModel,
    remaining,
  };
}
