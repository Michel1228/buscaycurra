-- La llave pública (la que va en el JavaScript de la web) no escribe ni en ofertas ni en avisos.
-- Quien escribe es siempre el servidor, con la clave de servicio, a la que esto no afecta.
-- De los avisos, cada usuario sigue leyendo y marcando como leídos los suyos.
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.ofertas        FROM anon, authenticated;
REVOKE INSERT, DELETE, TRUNCATE         ON public.notificaciones FROM anon, authenticated;
