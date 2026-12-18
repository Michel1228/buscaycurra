#!/usr/bin/env bash
# fin-prueba.sh — Aviso antes del primer cobro a quien tiene la semana gratis.
#
# Una vez por suscripcion (la marca la pone /api/marketing/fin-prueba). Lo lanza
# el crontab de lunes a viernes a las 09:00 UTC (10:00 en Madrid). Avisa a quien
# le acaba la prueba en menos de 3 dias, asi el viernes cubre el fin de semana.
#
# Ver a quien se le mandaria sin mandar nada:
#   curl -s -X POST "http://localhost:8892/api/marketing/fin-prueba?probar=1" -H "x-admin-secret: $SECRET"

set -uo pipefail

ENV=/root/.openclaw/workspace/buscaycurra-unified/.env.local
SECRET=$(grep -E '^ADMIN_SECRET=' "$ENV" | head -1 | cut -d= -f2- | tr -d '\r\042\047')

RESPUESTA=$(curl -s --max-time 300 -X POST \
  "http://localhost:8892/api/marketing/fin-prueba" \
  -H "x-admin-secret: $SECRET")

echo "$(date -u '+%Y-%m-%d %H:%M UTC')  $RESPUESTA"
