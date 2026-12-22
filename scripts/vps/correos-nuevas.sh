#!/bin/bash
# Correo de contacto para las ofertas RECIEN ENTRADAS, cada 10 minutos.
#
# POR QUE (20 dic 2026, lo pidio Michel: "que se procese practicamente de
# inmediato en cuanto entren")
#
# El correo se recogia del texto de la oferta y se repartia desde otras ofertas
# de la misma empresa solo de madrugada (mantenimiento-emails.sh, 03:40 UTC).
# Lo que entraba de dia salia en la web como "Sin email aun" hasta el dia
# siguiente. Medido el 20 dic a las 10:27 UTC: 0 de cada 100 ofertas de España
# entradas en las ultimas 6 h tenian correo; las de 6 a 24 h, 62 de cada 100.
#
# Hace lo mismo que el mantenimiento, pero solo con lo entrado en las ultimas
# 6 horas (por si una pasada falla o la base va lenta) y con los mismos SQL:
#   1. el correo que la empresa escribe en el texto de la oferta
#   2. el correo de esa empresa en ese pais (tabla correo_por_empresa, que el
#      mantenimiento rehace cada madrugada con todos los filtros)
#   3. a cuales se les puede escribir de verdad (tabla correo_estado,
#      correos-enviables.js, 22 dic 2026): la busqueda las pone primero
#
# Crontab (scripts/vps/crontab.txt):
#   */10 * * * * /usr/bin/flock -n /tmp/correos-nuevas.lock bash /root/correos-nuevas.sh >> /root/correos-nuevas.log 2>&1
renice -n 19 -p $$ >/dev/null 2>&1
VENTANA="6 hours"
PSQL=(docker exec -i buscaycurra-db psql -U buscaycurra -d buscaycurra -v ventana="$VENTANA")

# Si hay mas de 5.000 pendientes (el barrido de Adzuna de las 00:05 trae miles
# de golpe), propagar-emails.sql hace 5.000 y el resto va en la pasada siguiente.
S1=$("${PSQL[@]}" < /root/extraer-desc.sql 2>&1)
S2=$("${PSQL[@]}" < /root/propagar-emails.sql 2>&1)
ERR=$(printf '%s\n%s\n' "$S1" "$S2" | grep -m1 ERROR)
N1=$(echo "$S1" | grep -oP 'UPDATE \K[0-9]+' | tail -1)
N2=$(echo "$S2" | grep -oP 'UPDATE \K[0-9]+' | tail -1)

echo "$(date '+%F %T') del texto: ${N1:-0} | de su empresa: ${N2:-0}${ERR:+ | $ERR}"
node /root/correos-enviables.js --horas=6 2>&1 | grep -v " en 0 ofertas"
