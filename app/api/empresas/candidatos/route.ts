import { NextRequest, NextResponse } from "next/server";
import { getUsuario, correoSinVerificar } from "@/lib/auth-server";
import { cuentaEmpresa, cupoDelMes, verificadaSinPago, yaAbiertos } from "@/lib/empresas/cuenta";
import { candidatosVisibles, ordenarParaEmpresa, type FichaCandidato } from "@/lib/empresas/candidatos";
import { NIVELES } from "@/lib/empresas/reglas";

export const dynamic = "force-dynamic";

const POR_PAGINA = 24;

const texto = (v: unknown) => (typeof v === "string" ? v.trim() : "");

function aptitudesDe(v: unknown): string[] {
  const l = Array.isArray(v) ? v.map(texto) : texto(v).split(",").map((s) => s.trim());
  return l.filter(Boolean).slice(0, 4);
}

/**
 * FICHAS DE EJEMPLO para quien no es empresa verificada (17 dic 2026). Antes
 * veía fichas reales sin nombre (puesto, ciudad y aptitudes), pero la casilla
 * del candidato dice que le verán «empresas verificadas», y pagar el plan no
 * acredita a nadie. Así ve cómo será, sin datos de nadie.
 */
const EJEMPLOS = [
  ["Mozo de almacén", "Madrid", ["Carretilla elevadora", "Preparación de pedidos", "Turnos rotativos"]],
  ["Camarera de sala", "Valencia", ["Atención al cliente", "Bandeja", "Caja"]],
  ["Auxiliar de limpieza", "Sevilla", ["Limpieza de oficinas", "Productos químicos", "Mañanas"]],
  ["Repartidor", "Barcelona", ["Carné B", "Furgoneta", "Rutas urbanas"]],
  ["Dependienta", "Zaragoza", ["Reposición", "Caja", "Escaparates"]],
  ["Ayudante de cocina", "Málaga", ["Manipulador de alimentos", "Cocina fría", "Fines de semana"]],
].map(([puesto, ciudad, aptitudes], i) => ({
  id: `ejemplo-${i + 1}`, nombre: "Ficha de ejemplo", ciudad, puesto, aptitudes, ejemplo: true,
  email: null, telefono: null, abierto: false, referencias: 0, puntuacion: null, nivel: null, updatedAt: null,
}));

function puestoDe(cv: Record<string, unknown>): string {
  const exp = Array.isArray(cv.experiencia) ? cv.experiencia : [];
  return texto(cv.subtitulo) || texto((exp[0] as { puesto?: string } | undefined)?.puesto);
}

export async function GET(req: NextRequest) {
  const sinVerificar = await correoSinVerificar(req);
  if (sinVerificar) return sinVerificar;
  // Autenticación obligatoria
  const usuario = await getUsuario(req);
  if (!usuario) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const ciudad = searchParams.get("ciudad") || "";
  const keyword = searchParams.get("q") || "";
  const page = Math.max(1, parseInt(searchParams.get("page") || "1"));
  const offset = (page - 1) * POR_PAGINA;

  // Empresa verificada y activa: la suya o la que le ha dado acceso (lib/empresas/cuenta.ts).
  // Pagar el Plan Empresa ya no basta (21 nov 2026).
  const cuenta = await cuentaEmpresa(usuario).catch(() => null);
  if (!cuenta) {
    // Ni se consulta la base: quien no es empresa verificada (o lo es y aún no paga) solo ve ejemplos.
    const pendientePago = await verificadaSinPago(usuario).catch(() => false);
    return NextResponse.json({ candidatos: EJEMPLOS, ejemplos: true, pendientePago, esEmpresa: false, titular: false, cupo: null, pagina: 1, total: EJEMPLOS.length, alcance: null });
  }

  // LA VISIBILIDAD SE LEE DE user_cvs, QUE ES DONDE LA GUARDA EL CV.
  //
  // Desde el 14 may 2026 el interruptor "Visible para empresas" escribe en
  // user_cvs.visible_empresas (nuestra base de datos). Este portal seguía
  // preguntando a Supabase por profiles.visible_empresas, una columna que no
  // existe: la consulta fallaba sin avisar y las empresas veían siempre 0
  // candidatos. Comprobado el 17 oct 2026 con 16 personas que lo habían activado.
  // (La consulta está en lib/empresas/candidatos.ts.)
  try {
    const todos = await candidatosVisibles({ ciudad, q: keyword });

    // Una empresa verificada ve los de su alcance (su sector; ETT y agencias,
    // todos), de más puntuación a menos.
    const lista: FichaCandidato[] = ordenarParaEmpresa(todos, cuenta.alcance);
    const pagina = lista.slice(offset, offset + POR_PAGINA);

    // EL CONTACTO, SOLO DE LOS YA ABIERTOS (4 nov 2026). Abrir uno gasta cupo
    // del mes (/talento/[id]); si la lista diera el correo y el teléfono de
    // todos, el cupo no serviría de nada.
    const abiertos = await yaAbiertos(cuenta.empresaId, pagina.map((c) => c.id));
    const candidatos = pagina.map((c) => {
      const cv = c.cv;
      const abierto = abiertos.has(c.id);
      return {
        id: c.id,
        nombre: [texto(cv.nombre), texto(cv.apellidos)].filter(Boolean).join(" "),
        ciudad: texto(cv.ciudad) || "España",
        puesto: puestoDe(cv),
        aptitudes: aptitudesDe(cv.aptitudes),
        email: abierto ? texto(cv.email) || null : null,
        telefono: abierto ? texto(cv.telefono) || null : null,
        abierto,
        referencias: c.referencias,
        puntuacion: c.puntuacion.total,
        nivel: NIVELES[c.puntuacion.nivel],
        updatedAt: c.actualizado,
      };
    });

    const cupo = await cupoDelMes(cuenta.empresaId);
    return NextResponse.json({
      candidatos, esEmpresa: true, titular: !!cuenta.titular, cupo, pagina: page, total: lista.length,
      alcance: { ...cuenta.alcance, razonSocial: cuenta.razonSocial },
    });
  } catch (error) {
    console.error("[empresas/candidatos] Error:", error);
    return NextResponse.json({ error: "Error interno" }, { status: 500 });
  }
}
