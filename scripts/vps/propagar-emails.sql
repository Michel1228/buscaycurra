-- Propaga el email entre ofertas de la MISMA empresa y el MISMO país, POR LOTES.
-- Por lotes con SKIP LOCKED: en una sola sentencia chocaba con los syncs, que
-- escriben en esta tabla a todas horas.
--
-- El correo de cada empresa sale de correo_por_empresa, que rehace
-- correo-por-empresa.sql cada madrugada con todos los filtros (dominios
-- repartidos entre muchas empresas, portales de empleo, nombres de relleno).
--
-- :ventana (20 dic 2026) = desde cuando mirar las ofertas, por su "createdAt".
-- mantenimiento-emails.sh pasa '100 years' (todas, de madrugada) y
-- correos-nuevas.sh '6 hours' (las recien entradas, cada 10 minutos).
WITH lote AS (
  SELECT j.id, m.email
    FROM "JobListing" j
    JOIN correo_por_empresa m ON lower(j.company) = m.empresa AND lower(j.country) = m.pais
   WHERE j."isActive" = true
     AND (j."expiresAt" > now() OR j."expiresAt" IS NULL)
     -- Con COALESCE y no "IS NULL OR = ''": asi Postgres no cruza el indice de
     -- "sin correo" (3 millones de filas). Medido el 20 dic en produccion:
     -- 30 h de ofertas, de 36 s a 11 s; todas (madrugada), de 1:51 a 1:24.
     AND COALESCE(j."contactEmail", '') = ''
     AND j."createdAt" > now() - :'ventana'::interval
   LIMIT 5000
   FOR UPDATE OF j SKIP LOCKED
)
UPDATE "JobListing" j
   SET "contactEmail" = l.email,
       "contactEmailConfianza" = COALESCE(j."contactEmailConfianza", 'media')
  FROM lote l
 WHERE j.id = l.id;
