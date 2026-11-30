-- ofertas-por-ciudad.sql — Las ofertas vivas, una fila por ciudad (30 nov 2026).
--
-- PARA QUÉ. "Ofertas parecidas" (lib/job-search/ofertas-parecidas.ts) busca las
-- ofertas de un puesto en una ciudad. En "JobListing" las de una misma ciudad
-- están repartidas por toda la tabla (5,5 GB): Christchurch + "manager" leía
-- 3.200 páginas sueltas del disco (4,4 s en calma, más de 8 s con carga), y eso
-- daba 1.600-2.000 consultas cortadas al día. Aquí cada ciudad es UNA fila con
-- sus ofertas en listas ordenadas por fecha: leer una ciudad es leer una fila.
-- Después solo se buscan en "JobListing", por su clave, las 60 que se enseñan.
--
-- CÓMO. Se rehace cada noche (scripts/vps/ofertas-por-ciudad.sh, 01:30 UTC) en
-- una tabla nueva y se cambia por la vieja de golpe; si algo falla, se queda la
-- de ayer. Lo que entra o caduca durante el día no se ve hasta la noche: el
-- recuadro ya se guardaba un día en Redis, y las 60 se vuelven a mirar vivas.
--
-- La ciudad va sin tildes con el MISMO translate() que la consulta de siempre,
-- para que "ILIKE '%ciudad%'" encuentre exactamente lo mismo.

SET statement_timeout = '30min';
SET work_mem = '64MB';

DROP TABLE IF EXISTS ofertas_por_ciudad_nueva;

CREATE TABLE ofertas_por_ciudad_nueva AS
SELECT translate(city, 'áéíóúñüÁÉÍÓÚÑÜàèìòùÀÈÌÒÙ', 'aeiounuAEIOUNUaeiouAEIOU') AS ciudad,
       array_agg(id ORDER BY "scrapedAt" DESC NULLS LAST, id) AS ids,
       array_agg(title ORDER BY "scrapedAt" DESC NULLS LAST, id) AS titulos,
       array_agg("scrapedAt" ORDER BY "scrapedAt" DESC NULLS LAST, id) AS fechas,
       count(*)::int AS total
  FROM "JobListing"
 WHERE "isActive" AND ("expiresAt" > NOW() OR "expiresAt" IS NULL)
   AND city IS NOT NULL AND city <> ''
 GROUP BY 1;

CREATE INDEX ofertas_por_ciudad_nueva_trgm ON ofertas_por_ciudad_nueva USING gin (ciudad gin_trgm_ops);
ANALYZE ofertas_por_ciudad_nueva;
-- El cambio por la vieja lo hace ofertas-por-ciudad.sh, que lo reintenta.
