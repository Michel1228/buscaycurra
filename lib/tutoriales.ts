/**
 * Los tutoriales en vídeo (18 dic 2026): grabados en la web de pruebas con
 * cuentas inventadas, con la voz de Guzzi. Cada uno es public/tutoriales/<id>.mp4
 * con su portada .jpg. Aquí la lista; se ven en /tutoriales, en la portada y, el
 * que toca, dentro de cada pantalla (components/tutoriales).
 */
export type Tutorial = { id: string; titulo: string; desc: string; dur: string; etiqueta?: string };

export const TUTORIAL_GENERAL: Tutorial = {
  id: "quienes-somos", dur: "48 s",
  titulo: "BuscayCurra en un minuto",
  desc: "Quiénes somos, qué hace Guzzi por ti y cómo empezar.",
};

export const TUTORIALES_CANDIDATOS: Tutorial[] = [
  { id: "cv-en-un-minuto", dur: "33 s", titulo: "Tu CV en un minuto", desc: "Rellenas tus datos, eliges plantilla y color, y listo para mandar." },
  { id: "habla-con-guzzi", dur: "45 s", etiqueta: "Nuevo", titulo: "Habla con Guzzi: escríbele o llámale",
    desc: "Pídele ofertas por escrito o llámale y habla con él en directo, con silenciar y colgar. La llamada la estamos abriendo poco a poco." },
  { id: "ensaya-tu-entrevista", dur: "33 s", titulo: "Ensaya tu entrevista", desc: "Preguntas de tu sector, contestas hablando o escribiendo y te dice qué pulir." },
];

export const TUTORIALES_EMPRESAS: Tutorial[] = [
  { id: "empresas-candidatos", dur: "47 s", titulo: "Encuentra a tu próximo empleado", desc: "Candidatos de tu sector por ciudad y perfil, con su CV y su contacto, y tu propia entrevista." },
];
