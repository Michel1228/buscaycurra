#!/usr/bin/env bash
# semana-gratis.sh — «Prueba Esencial 7 dias gratis» a quien esta en el plan gratis.
#
# Una vez por persona (la marca la pone /api/marketing/semana-gratis). Lo lanza
# el crontab de lunes a viernes a las 09:00 UTC (10:00 en Madrid): cada pasada
# avisa a quien se haya registrado desde la anterior, y a nadie dos veces.
#
# Ver a quien se le mandaria sin mandar nada:
#   curl -s -X POST "http://localhost:8892/api/marketing/semana-gratis?probar=1" -H "x-admin-secret: $SECRET"

set -uo pipefail

ENV=/root/.openclaw/workspace/buscaycurra-unified/.env.local
SECRET=$(grep -E '^ADMIN_SECRET=' "$ENV" | head -1 | cut -d= -f2- | tr -d '\r\042\047')

RESPUESTA=$(curl -s --max-time 300 -X POST \
  "http://localhost:8892/api/marketing/semana-gratis" \
  -H "x-admin-secret: $SECRET")

echo "$(date -u '+%Y-%m-%d %H:%M UTC')  $RESPUESTA"
