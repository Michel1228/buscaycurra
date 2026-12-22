-- Emails que la propia oferta trae escritos en su descripcion.
-- Son los mejores que podemos tener: los ha puesto la empresa para que le
-- escriban, no son deducidos por patron ni sacados de una web corporativa.
-- Se marcan con confianza 'alta' por eso mismo.
--
-- :ventana (20 dic 2026) = desde cuando mirar las ofertas, por su "createdAt".
-- mantenimiento-emails.sh pasa '100 years' (todas, de madrugada) y
-- correos-nuevas.sh '6 hours' (las recien entradas, cada 10 minutos).
--
-- La terminacion va toda en minusculas o toda en mayusculas (23 dic 2026): muchos
-- anuncios pegan la frase siguiente («...@gmail.com.Para mas informacion») y se
-- guardaba gmail.com.para, que no existe. Si asi no sale ninguno, como antes.
WITH extraidos AS (
  SELECT id,
         lower(COALESCE(
           (regexp_match(description, '[A-Za-z0-9._%+-]+@(?:[A-Za-z0-9-]+\.)+(?:[a-z]{2,}|[A-Z]{2,})'))[1],
           (regexp_match(description, '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'))[1])) AS email
  FROM "JobListing"
  WHERE "isActive" = true
    AND ("expiresAt" > now() OR "expiresAt" IS NULL)
    AND ("contactEmail" IS NULL OR "contactEmail" = '')
    AND "createdAt" > now() - :'ventana'::interval
    AND description ~* '[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}'
),
limpios AS (
  SELECT id, email FROM extraidos
  WHERE email IS NOT NULL
    -- Buzones que no leen personas
    AND email NOT LIKE '%noreply%' AND email NOT LIKE '%no-reply%'
    AND email NOT LIKE '%donotreply%' AND email NOT LIKE '%do-not-reply%'
    -- Direcciones de ejemplo y de los propios portales
    AND email NOT LIKE '%example%' AND email NOT LIKE '%ejemplo%'
    AND email NOT LIKE '%@sentry%' AND email NOT LIKE '%@indeed%'
    AND email NOT LIKE '%@adzuna%' AND email NOT LIKE '%@jooble%'
    AND email NOT LIKE '%@linkedin%' AND email NOT LIKE '%@careerjet%'
    -- Ficheros que la regex confunde con correos (imagen@2x.png)
    AND email !~ '\.(png|jpg|jpeg|gif|svg|webp|css|js)$'
    AND length(email) BETWEEN 6 AND 100
)
UPDATE "JobListing" j
   SET "contactEmail" = l.email,
       "contactEmailConfianza" = 'alta'
  FROM limpios l
 WHERE j.id = l.id;
