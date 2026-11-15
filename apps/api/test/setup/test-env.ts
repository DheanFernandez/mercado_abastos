// Variables de las pruebas de integración. Por defecto apuntan a docker-compose.test.yml;
// la CI usa los mismos puertos en sus `services`. TEST_PG_URL y TEST_REDIS_URL permiten cambiarlos.
const PG_SERVIDOR = process.env.TEST_PG_URL ?? 'postgresql://postgres:postgres@localhost:54329';
const REDIS_URL = process.env.TEST_REDIS_URL ?? 'redis://localhost:63799';

/** Base de datos de mantenimiento, desde la que se crea y se borra la de pruebas. */
export const PG_ADMIN_URL = `${PG_SERVIDOR}/postgres`;
export const TEST_DB_NAME = 'mercado_test';

export const testEnv = {
  NODE_ENV: 'test',
  DATABASE_URL: `${PG_SERVIDOR}/${TEST_DB_NAME}`,
  REDIS_URL,
  JWT_SECRET: 'secreto-de-pruebas-de-integracion-0123456789',
  SUPABASE_URL: 'http://localhost:54321',
  SUPABASE_ANON_KEY: 'anon-de-pruebas',
  SUPABASE_SERVICE_ROLE_KEY: 'service-de-pruebas',
  EMAIL_PROVIDER: 'console',
  APP_WEB_URL: 'http://localhost:3000',
  // Con este secreto las pruebas fijan la IP del cliente con x-real-ip (ver test/setup/ip.ts).
  ORIGIN_SECRET: 'secreto-de-origen-de-pruebas-0123456789abcdef',
} satisfies Record<string, string>;
