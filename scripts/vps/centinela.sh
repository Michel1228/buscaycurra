#!/usr/bin/env bash
# centinela.sh — Pregunta cada mañana al centinela si la aplicacion dice la
# verdad y MANDA UN PARTE POR CORREO todos los dias, vaya bien o mal.
#
# POR QUE EXISTE
#
# /api/admin/centinela hace 12 comprobaciones contra los datos reales de
# produccion: paises vacios, fuentes calladas, envios colgados, CVs vacios...
# Cada una nace de un fallo que paso de verdad y que devolvia 200 con buena
# pinta, asi que ningun chequeo de "esta caido" lo habria visto.
#
# Se programo primero como workflow de GitHub y nunca llego a ejecutarse:
# GitHub solo lanza calendarios programados desde la rama main, y alli se
# desactivaron el 5 jul 2026. Todas las tareas viven en el crontab de root del
# VPS; la copia versionada esta en scripts/vps/crontab.txt.
#
# POR QUE CORREO Y NO UN LOG
#
# El vigilante que ya habia (watchdog-bc.sh) solo escribe en
# /tmp/watchdog-alerts.log, que no lee nadie. Un aviso que nadie ve es el mismo
# fallo silencioso que el centinela intenta cazar.
#
# CUANDO AVISA
#
# Todos los dias. Hasta el 4 dic 2026 solo escribia cuando cambiaba el
# resultado, y del 1 al 4 dic (33 de 33 bien) no mando nada: Michel no sabia si
# todo iba bien o si el centinela se habia parado. Ahora el ASUNTO dice el
# estado de un vistazo ("todo bien (33 de 33)" o "N fallos — cual"), para que
# el correo diario se pueda leer sin abrirlo.
#
# Lleva tambien las caidas de la web de las ultimas 24 h que apunto el
# vigilante (/root/vigilante-app.log, cada 5 min).
#
# El resultado anterior se guarda en /root/.centinela-ultimo-estado, para decir
# si algo ha cambiado desde ayer.

set -uo pipefail

ENV=/root/.openclaw/workspace/buscaycurra-unified/.env.local
leer() { grep -E "^$1=" "$ENV" | head -1 | cut -d= -f2- | tr -d '\r\042\047'; }

SECRET=$(leer ADMIN_SECRET)
DESTINO=$(leer ADMIN_EMAILS)
[ -n "$DESTINO" ] || DESTINO=$(leer NEXT_PUBLIC_ADMIN_EMAIL)
ESTADO=/root/.centinela-ultimo-estado
RESPUESTA=$(mktemp)
trap 'rm -f "$RESPUESTA"' EXIT

# Hasta 10 minutos. Con 270 s, el 4 nov 2026 se cortó antes de que contestara:
# con el robo de CPU alto, recorrer las ofertas y el recorrido de usuario
# pasaban de 4 minutos, y un corte es "no hubo respuesta", otro fallo mas.
CODIGO=$(curl -s -o "$RESPUESTA" -w '%{http_code}' --max-time 600 \
  "http://localhost:8892/api/admin/centinela" -H "x-admin-secret: $SECRET")

# La clave de Resend viaja en el entorno del proceso y no como argumento: los
# argumentos se ven en `ps` mientras el script corre.
RESEND_API_KEY=$(leer RESEND_API_KEY) \
DESTINO="$DESTINO" CODIGO="$CODIGO" ESTADO="$ESTADO" RESPUESTA="$RESPUESTA" \
python3 - <<'PY'
import datetime, json, os, sys, urllib.request

utc = datetime.timezone.utc
codigo = os.environ.get("CODIGO", "")
estado = os.environ["ESTADO"]
destino = [d.strip() for d in os.environ.get("DESTINO", "").split(",") if d.strip()]
clave = os.environ.get("RESEND_API_KEY", "")
ahora = datetime.datetime.now(utc).strftime("%Y-%m-%d %H:%M UTC")

try:
    with open(os.environ["RESPUESTA"], encoding="utf-8") as fh:
        comprobaciones = json.load(fh)["comprobaciones"]
except Exception:
    # Sin respuesta legible el centinela no ha podido mirar. Eso NO es un
    # aprobado: es no haber mirado, y se trata como un fallo mas.
    comprobaciones = [{
        "nombre": "el centinela responde",
        "bien": False,
        "detalle": f"no hubo respuesta legible (HTTP {codigo or 'sin conexion'})",
        "nacioDe": "no haber podido mirar no es un aprobado",
    }]

fallos = sorted(c["nombre"] for c in comprobaciones if not c.get("bien"))
huella = "|".join(fallos)
anterior = None
if os.path.exists(estado):
    with open(estado, encoding="utf-8") as fh:
        anterior = fh.read().strip()

if anterior is None:
    motivo = "primera ejecucion"
elif huella != anterior:
    motivo = "el resultado ha cambiado desde ayer"
elif fallos:
    motivo = "siguen los mismos fallos que ayer"
else:
    motivo = "parte diario: todo sigue bien"

pasan = len(comprobaciones) - len(fallos)
print(f"{ahora}  {pasan} pasan, {len(fallos)} fallan  ·  parte enviado ({motivo})")

with open(estado, "w", encoding="utf-8") as fh:
    fh.write(huella)

# Caidas de la web en las ultimas 24 h, segun el vigilante (lineas "AAAA-MM-DD HH:MM UTC  web HTTP ...")
caidas = []
try:
    hace_24h = datetime.datetime.now(utc) - datetime.timedelta(hours=24)
    with open("/root/vigilante-app.log", encoding="utf-8", errors="replace") as fh:
        for linea in fh:
            try:
                cuando = datetime.datetime.strptime(linea[:16], "%Y-%m-%d %H:%M").replace(tzinfo=utc)
            except ValueError:
                continue
            if cuando >= hace_24h and " web HTTP " in linea:
                caidas.append(linea.strip())
except OSError:
    caidas = None

if fallos:
    plural = "s" if len(fallos) != 1 else ""
    asunto = f"Centinela BuscayCurra: {len(fallos)} fallo{plural} — {fallos[0]}"
elif anterior and anterior != huella:
    asunto = f"Centinela BuscayCurra: todo vuelve a estar bien ({pasan} de {pasan})"
else:
    asunto = f"Centinela BuscayCurra: todo bien ({pasan} de {pasan})"
if caidas:
    asunto += f" · la web cayó {len(caidas)} vez" if len(caidas) == 1 else f" · la web cayó {len(caidas)} veces"

lineas = [f"Centinela de BuscayCurra · {ahora}", f"{motivo[0].upper()}{motivo[1:]}.", ""]
if caidas is None:
    lineas += ["Caidas de la web (vigilante): no he podido leer su registro.", ""]
elif caidas:
    lineas += ["Caidas de la web en las ultimas 24 h (vigilante):"] + [f"  {c}" for c in caidas] + [""]
else:
    lineas += ["Caidas de la web en las ultimas 24 h (vigilante): ninguna.", ""]
for c in comprobaciones:
    if not c.get("bien"):
        lineas += [
            f"MAL  {c['nombre']}",
            f"     {c.get('detalle', '')}",
            f"     nacio de: {c.get('nacioDe') or '-'}",
            "",
        ]
lineas.append("Lo que esta bien:")
lineas += [f"  OK  {c['nombre']}" for c in comprobaciones if c.get("bien")]
lineas += ["", "Recibes este parte cada mañana, vaya bien o mal."]

if not clave or not destino:
    print("  ERROR: falta RESEND_API_KEY o ADMIN_EMAILS en .env.local; el aviso NO se ha enviado")
    with open(estado, "w", encoding="utf-8") as fh:
        fh.write("__aviso_no_enviado__")
    sys.exit(1)

cuerpo = json.dumps({
    "from": "Centinela BuscayCurra <noreply@buscaycurra.es>",
    "to": destino,
    "subject": asunto,
    "text": "\n".join(lineas),
}).encode("utf-8")
# User-Agent propio: OBLIGATORIO. La API de Resend esta detras de Cloudflare,
# que rechaza la identificacion por defecto de Python ("Python-urllib/3.x") con
# un 403 "error code: 1010". Comprobado el 15 sep 2026 con la misma clave: sin
# esta cabecera 403, con ella 200. El primer aviso del centinela no salio por
# esto, con la clave buena y el dominio verificado.
peticion = urllib.request.Request(
    "https://api.resend.com/emails",
    data=cuerpo,
    method="POST",
    headers={
        "Authorization": f"Bearer {clave}",
        "Content-Type": "application/json",
        "User-Agent": "buscaycurra-centinela/1.0",
    },
)
try:
    with urllib.request.urlopen(peticion, timeout=30) as r:
        print(f"  correo enviado a {len(destino)} destinatario(s) (HTTP {r.status})")
except Exception as e:
    # Si el correo no sale no se da por avisado: se deja una huella imposible
    # para que la proxima ejecucion vea "cambio" y lo vuelva a intentar.
    with open(estado, "w", encoding="utf-8") as fh:
        fh.write("__aviso_no_enviado__")
    # El cuerpo de la respuesta dice el motivo. Sin el, el primer fallo solo
    # decia "403 Forbidden" y hubo que ir a buscar la causa a mano.
    motivo_error = ""
    if hasattr(e, "read"):
        try:
            motivo_error = " · " + e.read().decode("utf-8", "replace")[:300]
        except Exception:
            pass
    print(f"  ERROR enviando el correo: {e}{motivo_error}")
    sys.exit(1)
PY
