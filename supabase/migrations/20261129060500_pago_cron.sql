-- Spec 008: programación (pg_cron) de la expiración de pedidos no pagados y de la purga de `webhook_events`.
-- Migración CONDICIONADA a la extensión: pg_cron no existe en el Postgres del Docker local ni de las pruebas, así que
-- allí solo emite un NOTICE y no hace nada (la expiración se prueba llamando a `expirar_pedidos_no_pagados()` y,
-- como respaldo, `crear_pedido` y la lectura de un pedido vencido lo expiran de forma perezosa). En Supabase se
-- habilita la extensión desde el dashboard (Database → Extensions) y esta migración agenda los dos trabajos.
-- Repetirla es inocuo: `cron.schedule` con el mismo nombre actualiza el trabajo, no lo duplica.
-- Reversible: select cron.unschedule('expirar-pedidos-no-pagados'); select cron.unschedule('purgar-webhook-events');
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_available_extensions WHERE name = 'pg_cron') THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    -- Cada 5 minutos: con el límite de 30 min, el stock de un pedido sin pagar vuelve en ≤ 35 min (SC-004).
    PERFORM cron.schedule(
      'expirar-pedidos-no-pagados', '*/5 * * * *', 'select public.expirar_pedidos_no_pagados()');
    -- Cada día a las 03:00: se conservan 30 días de notificaciones (solo ids; sin cuerpo ni cabeceras).
    PERFORM cron.schedule(
      'purgar-webhook-events', '0 3 * * *',
      $job$delete from public.webhook_events where received_at < now() - interval '30 days'$job$);
  ELSE
    RAISE NOTICE 'pg_cron no está disponible: no se programan la expiración ni la purga (se omite sin error).';
  END IF;
END
$$;
