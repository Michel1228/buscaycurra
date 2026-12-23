-- El mejor correo de cada empresa en cada pais, en una tabla pequeña
-- (correo_por_empresa). La rehace mantenimiento-emails.sh cada madrugada,
-- despues de limpiar los correos no fiables y antes de repartirlos.
--
-- POR QUE UNA TABLA (20 dic 2026)
--
-- Antes propagar-emails.sql calculaba esto en cada pasada, mirando 5 millones
-- de ofertas: unos 7 minutos cada vez, solo una vez al dia. Lo que entraba de
-- dia esperaba hasta la madrugada siguiente. Medido el 20 dic a las 10:27 UTC:
-- 0 de cada 100 ofertas de España entradas en las ultimas 6 h tenian correo, y
-- 62 de cada 100 de las de 6 a 24 h. Con la tabla, correos-nuevas.sh reparte el
-- correo a las ofertas nuevas cada 10 minutos en milisegundos.
--
-- Los filtros son los que tenia propagar-emails.sql:
DROP TABLE IF EXISTS correo_por_empresa_nueva;
CREATE TABLE correo_por_empresa_nueva AS
-- No se reparten los correos cuyo dominio ya aparece repartido entre muchas
-- empresas sin relacion. Sin este filtro, el mantenimiento se mordia la cola:
-- la propagacion extendia direcciones dudosas y la limpieza las borraba en la
-- pasada siguiente, una y otra vez.
WITH promiscuos AS (
  SELECT split_part("contactEmail",'@',2) AS dom
    FROM "JobListing"
   WHERE "isActive" = true AND "contactEmail" <> ''
   GROUP BY 1
  HAVING count(DISTINCT lower(company)) > 80
)
-- POR PAÍS (3 nov 2026): el correo de Amazon en Alemania (amazon.de) acababa en
-- las ofertas de Amazon en España. Ahora solo se reparte dentro del mismo país.
SELECT DISTINCT ON (lower(company), lower(country))
       lower(company) AS empresa, lower(country) AS pais, "contactEmail" AS email
  FROM "JobListing" j
 WHERE "contactEmail" IS NOT NULL AND "contactEmail" <> ''
   AND company IS NOT NULL AND company <> ''
   AND country IS NOT NULL AND country <> ''
   AND lower(trim(company)) NOT IN (
     'empresa europea','empresa','company','ver en oferta','confidencial',
     'confidential','n/a','na','sin especificar','no especificado','private',
     'empresa confidencial','recruiter','recruitment','agency','ett','-','.')
   -- PORTALES DE EMPLEO (8 nov 2026): su correo no es el de quien contrata, y
   -- repartirlo a las ofertas "Domestiko" sin correo las volvería a llenar.
   -- Misma lista que lib/job-search/portales-empleo.ts.
   AND split_part("contactEmail",'@',2) NOT IN (
     'superprof.com','placements24.com','domestiko.com','fonction-publique.gouv.fr','nlwerkt.nl',
     'direct-emploi.com','free-work.com','jobgether.com','france-travail.com','cronoshare.com',
     'ernesto.com','ernesto.de','ernesto.it','ernesto.pt','sitly.com','collective.work',
     'collectivework.com','collectiveworks.net','banen.com','mercor.com','jobbydoo.com','jobbydoo.it',
     'jobtome.com','yoopies.com','infegy.com','talantir.ai','babysits.com','directemploi.com',
     'hosteleo.com','gserviceaccount.com','ziprecruiter.com','francetravail.fr','studentjob.co.uk','meteojob.com')
   AND NOT EXISTS (SELECT 1 FROM promiscuos p
                   WHERE p.dom = split_part(j."contactEmail",'@',2)
                     AND p.dom NOT IN ('gmail.com','hotmail.com','outlook.com','yahoo.com'))
   -- EL CORREO DE UNA PERSONA O DE UNA OFICINA NO SE REPARTE (23 dic 2026): lo escribio
   -- la empresa en un anuncio y se copiaba a todos los suyos (correos-enviables.js).
   AND NOT EXISTS (SELECT 1 FROM correo_estado ce
                   WHERE ce.empresa = lower(j.company) AND ce.pais = lower(j.country)
                     AND ce.email = lower(j."contactEmail") AND ce.motivo = 'solo_su_oferta')
 ORDER BY lower(company), lower(country),
          CASE "contactEmailConfianza" WHEN 'alta' THEN 0 WHEN 'media' THEN 1 ELSE 2 END,
          "scrapedAt" DESC;

ALTER TABLE correo_por_empresa_nueva ADD CONSTRAINT correo_por_empresa_nueva_pkey PRIMARY KEY (empresa, pais);

-- El cambio, de golpe: quien la este leyendo espera un instante y sigue.
BEGIN;
DROP TABLE IF EXISTS correo_por_empresa;
ALTER TABLE correo_por_empresa_nueva RENAME TO correo_por_empresa;
ALTER TABLE correo_por_empresa RENAME CONSTRAINT correo_por_empresa_nueva_pkey TO correo_por_empresa_pkey;
COMMIT;

SELECT count(*) AS empresas_con_correo FROM correo_por_empresa;
