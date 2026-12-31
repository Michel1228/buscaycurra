# Banco de pruebas

Antes de subir algo (a la web, a Google Play o a la App Store), se prueba aquí, en el
ordenador de Michel. **Si el banco no sale todo en verde, no se sube.**

## Cómo se lanza

- Doble clic en **«Probar BuscayCurra.cmd»**, en el escritorio:
  - **1 = rápido.** Comprueba el código, el sello y la llamada con un Google de mentira. No gasta nada.
  - **2 = completo.** Lo mismo, más una llamada real con Google y la clave de voz de producción.
    Gasta una de las pocas llamadas gratis del día.
- Desde la terminal, en la raíz del repositorio: `node pruebas/banco.mjs [--real] [--produccion] [--solo=tipos|sello|llamada|produccion]`

El informe se guarda en `Escritorio\Pruebas BuscayCurra\informe.md`, junto con las capturas.

## Qué prueba

| Parte | Qué mira |
|---|---|
| tipos | Que el código compila (TypeScript). |
| sello | Las comprobaciones de los arreglos de siempre (`scripts/sello-verificacion.mjs`). |
| llamada | Llamar a Guzzi como en la app de Android 1.0.9 y en el navegador: se abre la pantalla, Guzzi habla, te oye, busca ofertas en la base, se cuelga y queda en el chat. Y cuando algo falla (Google sin cupo, corte, el servidor no da pase, micrófono sin permiso, app vieja), que el chat diga por qué en vez de colgarse sin más. |
| llamada real | Con `--real`: la misma llamada con Google de verdad y una voz sintética en español. |
| guzzi | Que Guzzi conoce a su usuario (con un CV inventado de Tudela y tres ofertas inventadas): «búscame trabajo en Tudela» busca por su CV, sabe a qué se ha dedicado y no dice «no tengo acceso», la llamada lleva su CV sin teléfono, correo ni apellidos, y al abrir el chat enseña las ofertas nuevas de sus alertas sin repetirlas. La IA del chat es la gratuita de Groq. |
| avisos | Los avisos de Guzzi en el móvil: que Firebase de verdad acepta la clave del servidor (con tokens inventados, no llega a nadie), que una clave rota no borra a nadie, que el token del teléfono se guarda y cambia de dueño si cambia la cuenta, que en la app 1.0.10 (puente nativo de mentira) Guzzi pregunta en su chat y al decir que sí queda registrado, que tocar el aviso abre lo que dice, que la 1.0.9 ni lo intenta, y el envío de alertas entero hasta el chat de Guzzi. |
| tutoriales | Que los vídeos de ayuda se encuentran (portada, menús, «Mi CV» y «Entrevistas») y suenan de verdad, en ordenador y en móvil. |
| google | Lo que recibe Google de una ficha: la oferta retirada o caducada dice que está cerrada, con noindex, sin marcar y sin botón; la viva, marcada con su ciudad (nunca «España»); y las pantallas de registro, cerradas en robots.txt y con nofollow. |
| ofertas | Que Lanbide se sincroniza entera y que, si la base corta el guardado de una oferta (lo que pasó con Feina Activa el 19 dic), se reintenta y no se queda ninguna atrás. |
| produccion | Con `--produccion`: que la clave de voz del servidor tenga cupo hoy. No entra con ninguna cuenta. |

## Dónde corre

- Web de pruebas en `http://localhost:3100`, contra el Supabase y la base de PRUEBAS. Las claves
  salen de `CREDENCIALES\supabase-pruebas.txt`; la de voz, del almacén de Windows (HUBI). Nada de eso
  está en este repositorio, que es público.
- El Google de mentira está en `gemini-falso.mjs`: contesta como Gemini Live dentro del navegador de pruebas.

## Cada cosa nueva, con su prueba

Cuando se haga algo nuevo, se añade su prueba aquí (un fichero como `llamada.mjs` y una línea en
`banco.mjs`) antes de subirlo.
