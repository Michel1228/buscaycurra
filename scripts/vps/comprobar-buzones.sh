#!/usr/bin/env bash
# comprobar-buzones.sh — Confirma por adelantado los correos genéricos de las ofertas.
#
# Cada 10 minutos, 10 direcciones de una en una (la lógica está en
# /api/admin/comprobar-buzones). Más deprisa no: el 22 dic 2026, 30 preguntas en 20
# segundos hicieron que el proveedor cortara el puerto de correo media hora.
set -uo pipefail
ENV=/root/.openclaw/workspace/buscaycurra-unified/.env.local
SECRET=$(grep -E '^ADMIN_SECRET=' "$ENV" | head -1 | cut -d= -f2- | tr -d '\r\042\047')
R=$(curl -s --max-time 118 -X POST "http://localhost:8892/api/admin/comprobar-buzones?n=10" -H "x-sync-secret: $SECRET")
echo "$(date -u '+%F %H:%M') ${R:-sin respuesta}"
