#!/usr/bin/env bash
# sync-ofertas-publicas.sh — Ofertas de los servicios públicos de empleo
# (Lanbide, SEF Murcia, Feina Activa y ECYL) a JobListing, desde sus datos abiertos.
#
# Dos veces al día: las ofertas públicas cierran plazo en pocos días. La lógica
# está en /api/jobs/sync-ofertas-publicas (lib/job-search/ofertas-publicas.ts):
# cada fuente por separado, y lo que una fuente deja de publicar solo se retira
# si esa fuente respondió entera.
#
# Una llamada por fuente (19 dic 2026): Feina Activa son unas 4.600 ofertas y en
# ECYL se abre la ficha de cada una (~1 min), así que todas juntas ya no caben en
# un solo límite de tiempo. 590 s por fuente: Feina Activa tardó 322 s contra
# una base remota (19 dic 2026); en el servidor la base está al lado. Para lanzar una sola:
#   curl -s -X POST "http://localhost:8892/api/jobs/sync-ofertas-publicas?fuente=lanbide" -H "x-sync-secret: $SECRET"

set -uo pipefail

ENV=/root/.openclaw/workspace/buscaycurra-unified/.env.local
SECRET=$(grep -E '^ADMIN_SECRET=' "$ENV" | head -1 | cut -d= -f2- | tr -d '\r\042\047')

for FUENTE in lanbide sef-murcia feina-activa ecyl; do
  RESPUESTA=$(curl -s --max-time 590 -w ' HTTP %{http_code}' -X POST \
    "http://localhost:8892/api/jobs/sync-ofertas-publicas?fuente=$FUENTE" \
    -H "x-sync-secret: $SECRET")
  echo "$(date -u '+%Y-%m-%d %H:%M UTC')  $FUENTE  $RESPUESTA"
done
