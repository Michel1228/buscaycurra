#!/bin/bash
# Prioridad baja: este mantenimiento NO debe competir con las peticiones de
# usuarios. El servidor solo tiene 2 nucleos y llego a carga 8.5 por esto.
renice -n 19 -p $$ >/dev/null 2>&1
# Ciclo completo de emails de las ofertas. El orden importa:
#   1. RECOGER  los que la empresa escribe en el texto de la oferta (los mejores)
#   2. LIMPIAR  placeholders, dominios mal repartidos y empresas sin nombre real
#   3. PROPAGAR el email bueno al resto de ofertas de esa misma empresa
# Limpiar ANTES de propagar evita repartir un email equivocado por toda la tabla.
cd /root
log() { echo "$(date '+%F %T') $*"; }

docker cp /root/extraer-desc.sql       buscaycurra-db:/extraer.sql >/dev/null 2>&1
docker cp /root/limpiar-emails.sql     buscaycurra-db:/limp.sql    >/dev/null 2>&1
docker cp /root/limpiar-genericos.sql  buscaycurra-db:/gen.sql     >/dev/null 2>&1
docker cp /root/propagar-emails.sql    buscaycurra-db:/prop.sql    >/dev/null 2>&1
docker cp /root/correo-por-empresa.sql buscaycurra-db:/cpe.sql     >/dev/null 2>&1

# extraer.sql y prop.sql miran las ofertas entradas en :ventana. De madrugada,
# todas; correos-nuevas.sh las pasa con '6 hours' cada 10 minutos.
N1=$(docker exec buscaycurra-db psql -U buscaycurra -d buscaycurra -v ventana='100 years' -f /extraer.sql 2>&1 | grep -oP 'UPDATE \K[0-9]+' | tail -1)
log "recogidos del texto de la oferta: ${N1:-0}"

N2=$(docker exec buscaycurra-db psql -U buscaycurra -d buscaycurra -f /limp.sql 2>&1 | grep -oP 'UPDATE \K[0-9]+' | paste -sd+ | bc 2>/dev/null)
N3=$(docker exec buscaycurra-db psql -U buscaycurra -d buscaycurra -f /gen.sql 2>&1 | grep -oP 'UPDATE \K[0-9]+' | tail -1)
log "descartados por no fiables: ${N2:-0} + ${N3:-0} de empresas sin nombre real"

# El mejor correo de cada empresa y pais, ya limpio. Lo usan las pasadas de
# abajo y, durante el dia, correos-nuevas.sh con las ofertas recien entradas.
N4=$(docker exec buscaycurra-db psql -U buscaycurra -d buscaycurra -v ON_ERROR_STOP=1 -tA -f /cpe.sql 2>&1 | tail -1)
log "empresas con correo para repartir: ${N4:-?}"

TOTAL=0
for i in $(seq 1 12); do
  # 27 nov 2026: con la base lenta, las pasadas llegaron hasta las 9:12 UTC y
  # la web dejo de contestar. Pasadas las 6:30 UTC no se empieza otra: lo que
  # quede se propaga la noche siguiente.
  if (( 10#$(date -u +%H%M) >= 630 )); then log "pasadas las 6:30 UTC: el resto, manana"; break; fi
  N=$(docker exec buscaycurra-db psql -U buscaycurra -d buscaycurra -v ventana='100 years' -f /prop.sql 2>&1 | grep -oP 'UPDATE \K[0-9]+' | tail -1)
  N=${N:-0}; TOTAL=$((TOTAL+N)); [ "$N" -lt 100 ] && break
done
log "propagados a otras ofertas de la misma empresa: $TOTAL"

# A cuales de esos correos se les puede mandar un CV (22 dic 2026): lo leen la
# busqueda, la ficha de la oferta y el envio.
log "$(node /root/correos-enviables.js 2>&1 | paste -sd' ')"

COB=$(docker exec buscaycurra-db psql -U buscaycurra -d buscaycurra -tAc "SELECT round(100.0*count(*) FILTER (WHERE \"contactEmail\" <> '')/NULLIF(count(*),0),1) FROM \"JobListing\" WHERE \"isActive\"=true AND (\"expiresAt\" > now() OR \"expiresAt\" IS NULL)")
log "cobertura de email: ${COB}%"
