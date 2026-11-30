#!/usr/bin/env bash
# ofertas-por-ciudad.sh — Rehace cada noche la tabla de ofertas por ciudad.
# Qué es y para qué: scripts/vps/ofertas-por-ciudad.sql.
#
# En el servidor: /root/ofertas-por-ciudad.sh y /root/ofertas-por-ciudad.sql
# (copias de las de scripts/vps/; si se cambia una, cambiar la otra). Cron:
# 30 1 * * * /usr/bin/flock -n /tmp/ofertas-por-ciudad.lock bash /root/ofertas-por-ciudad.sh >> /root/ofertas-por-ciudad.log 2>&1

set -uo pipefail
P=(docker exec -i buscaycurra-db psql -U buscaycurra -d buscaycurra -X -q -v ON_ERROR_STOP=1)
ahora() { date -u '+%F %T'; }
inicio=$(date +%s)

if ! "${P[@]}" < "$(dirname "$0")/ofertas-por-ciudad.sql"; then
  echo "$(ahora) FALLO al calcular: se queda la tabla de ayer"
  exit 1
fi
calculo=$(( $(date +%s) - inicio ))

# El cambio, de golpe. Si una consulta tiene la tabla vieja abierta se espera
# como mucho 5 s; si no, se reintenta. Mientras, todo sigue con la vieja.
for intento in 1 2 3 4 5 6; do
  if "${P[@]}" -c "SET lock_timeout = '5s'" -c "BEGIN; DROP TABLE IF EXISTS ofertas_por_ciudad; ALTER TABLE ofertas_por_ciudad_nueva RENAME TO ofertas_por_ciudad; ALTER INDEX ofertas_por_ciudad_nueva_trgm RENAME TO ofertas_por_ciudad_trgm; COMMIT;" 2>/dev/null; then
    resumen=$("${P[@]}" -At -c "SELECT count(*) || ' ciudades, ' || sum(total) || ' ofertas, ' || pg_size_pretty(pg_total_relation_size('ofertas_por_ciudad')) FROM ofertas_por_ciudad")
    echo "$(ahora) bien: $resumen (calculo ${calculo} s, cambio al intento $intento)"
    exit 0
  fi
  sleep 20
done
echo "$(ahora) FALLO al cambiar la tabla (6 intentos): se queda la de ayer"
exit 1
