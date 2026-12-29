#!/usr/bin/env bash
# correo-vivo.sh — ¿Sigue Resend aceptando nuestros correos? Cada hora.
#
# El 29 dic 2026 se borró del DNS el registro que los firma y estuvieron 18
# horas sin salir; el centinela lo vio, pero avisa por correo. Esto avisa en la
# campana y en el móvil de los administradores (/api/admin/correo-vivo). Para
# ver a cuántos avisaría sin avisar a nadie:
#   curl -s -X POST "http://localhost:8892/api/admin/correo-vivo?probar=caido" -H "x-sync-secret: $SECRET"

set -uo pipefail

ENV=/root/.openclaw/workspace/buscaycurra-unified/.env.local
SECRET=$(grep -E '^ADMIN_SECRET=' "$ENV" | head -1 | cut -d= -f2- | tr -d '\r\042\047')

RESPUESTA=$(curl -s --max-time 60 -X POST \
  "http://localhost:8892/api/admin/correo-vivo" \
  -H "x-sync-secret: $SECRET")

# Solo se apunta lo que no va bien, para no llenar el registro.
case "$RESPUESTA" in
  *'"estado":"verified"'*) ;;
  *) echo "$(date -u '+%Y-%m-%d %H:%M UTC')  $RESPUESTA" ;;
esac
