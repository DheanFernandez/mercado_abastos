import { z } from 'zod';

// Una variable vacía en .env (`CLAVE=`) cuenta como ausente.
const required = (message: string) =>
  z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string({ error: 'falta' }).min(1, message),
  );

const urlWithProtocol = (protocols: string[], message: string) =>
  required(message).refine((value) => {
    try {
      return protocols.includes(new URL(value).protocol);
    } catch {
      return false;
    }
  }, message);

const DEV_ORIGINS = ['http://localhost:3000'];

// Lista separada por comas de orígenes exactos (esquema + host + puerto), p. ej.
// "https://mercado.vercel.app,https://mercado.pe". Se normaliza quitando la barra final.
const corsOrigins = z.preprocess(
  (value) => (value === '' ? undefined : value),
  z
    .string()
    .optional()
    .transform((value, ctx) => {
      if (value === undefined) return undefined;
      const origins = value
        .split(',')
        .map((origin) => origin.trim())
        .filter(Boolean);
      const invalid = origins.filter((origin) => {
        try {
          const url = new URL(origin);
          return (
            !['http:', 'https:'].includes(url.protocol) || url.origin !== origin.replace(/\/$/, '')
          );
        } catch {
          return true;
        }
      });
      if (origins.length === 0 || invalid.length > 0) {
        ctx.addIssue({
          code: 'custom',
          message: 'debe ser una lista de orígenes https://dominio separados por comas, sin rutas',
        });
        return z.NEVER;
      }
      return origins.map((origin) => new URL(origin).origin);
    }),
);

/** Entero opcional con valor por defecto y mínimo (variables AUTH_* y ARGON2_*). */
const entero = (porDefecto: number, minimo: number, message = `debe ser un entero ≥ ${minimo}`) =>
  z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number({ error: message }).int(message).min(minimo, message).default(porDefecto),
  );

/** Interruptor `true`/`false` con valor por defecto (vacío = por defecto). */
const siNo = (porDefecto: boolean) =>
  z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z
      .enum(['true', 'false'], { error: 'debe ser true o false' })
      .default(porDefecto ? 'true' : 'false')
      .transform((value) => value === 'true'),
  );

/** Límite por IP con el formato "peticiones/segundos" (p. ej. "20/900"). */
const limite = (porDefecto: string) =>
  z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .default(porDefecto)
      .transform((value, ctx) => {
        const match = /^(\d+)\/(\d+)$/.exec(value.trim());
        const max = Number(match?.[1]);
        const ventanaSegundos = Number(match?.[2]);
        if (!match || max < 1 || ventanaSegundos < 1) {
          ctx.addIssue({
            code: 'custom',
            message: 'debe tener el formato peticiones/segundos, p. ej. 20/900',
          });
          return z.NEVER;
        }
        return { max, ventanaSegundos };
      }),
  );

const opcional = <T extends z.ZodType>(schema: T) =>
  z.preprocess((value) => (value === '' ? undefined : value), schema.optional());

/** Monto decimal con hasta 2 decimales ("5", "5.5", "5.00") → céntimos enteros. */
const montoEnCentimos = (porDefecto: string, message: string) =>
  z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z
      .string()
      .default(porDefecto)
      .transform((value, ctx) => {
        const texto = value.trim().replace(',', '.');
        if (!/^\d{1,7}(\.\d{1,2})?$/.test(texto)) {
          ctx.addIssue({ code: 'custom', message });
          return z.NEVER;
        }
        return Math.round(Number(texto) * 100);
      }),
  );

/** Porcentaje decimal de 0 a 100 con hasta 2 decimales. */
const porcentaje = (porDefecto: string, message: string) =>
  z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z
      .string()
      .default(porDefecto)
      .transform((value, ctx) => {
        const texto = value.trim().replace(',', '.');
        const numero = Number(texto);
        if (!/^\d{1,3}(\.\d{1,2})?$/.test(texto) || numero < 0 || numero > 100) {
          ctx.addIssue({ code: 'custom', message });
          return z.NEVER;
        }
        return numero;
      }),
  );

const origen = (message: string) =>
  z.string().refine((value) => {
    try {
      const url = new URL(value);
      return ['http:', 'https:'].includes(url.protocol) && url.origin === value.replace(/\/$/, '');
    } catch {
      return false;
    }
  }, message);

// Mínimos de OWASP para argon2id (research R4).
const OWASP_ARGON2 = { memoryKib: 19456, timeCost: 2, parallelism: 1 };

export const baseSchema = z.object({
  NODE_ENV: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.enum(['development', 'production', 'test']).default('development'),
  ),
  CORS_ORIGINS: corsOrigins,
  PORT: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.coerce.number({ error: 'debe ser un número' }).int().min(1).max(65535).default(4000),
  ),
  DATABASE_URL: urlWithProtocol(
    ['postgres:', 'postgresql:'],
    'debe ser una URL postgres:// o postgresql:// (Session pooler de Supabase)',
  ),
  REDIS_URL: urlWithProtocol(['redis:', 'rediss:'], 'debe ser una URL redis:// o rediss://'),
  JWT_SECRET: required('falta').pipe(z.string().min(32, 'debe tener al menos 32 caracteres')),
  SUPABASE_URL: urlWithProtocol(['https:', 'http:'], 'debe ser una URL https://'),
  SUPABASE_ANON_KEY: required('falta'),
  SUPABASE_SERVICE_ROLE_KEY: required('falta'),

  // Web y cabeceras de origen (research R3).
  APP_WEB_URL: opcional(origen('debe ser un origen http(s)://dominio sin ruta')),
  ORIGIN_SECRET: opcional(z.string().min(32, 'debe tener al menos 32 caracteres')),
  COOKIE_SECURE: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z
      .enum(['true', 'false'], { error: 'debe ser true o false' })
      .default('true')
      .transform((value) => value === 'true'),
  ),

  // Correo (research R7).
  EMAIL_PROVIDER: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.enum(['console', 'brevo'], { error: 'debe ser console o brevo' }).default('console'),
  ),
  BREVO_API_KEY: opcional(z.string()),
  EMAIL_FROM: opcional(z.email({ error: 'debe ser un email' })),
  EMAIL_FROM_NAME: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.string().default('AyacuchoMarket'),
  ),

  // Almacenamiento de imágenes (spec 003, research R4): `memoria` es un doble para desarrollo local y
  // pruebas; en producción es obligatorio `supabase`.
  ALMACEN_IMAGENES: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z.enum(['supabase', 'memoria'], { error: 'debe ser supabase o memoria' }).default('memoria'),
  ),
  STORAGE_BUCKET: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .string()
      .regex(/^[a-z0-9-]{3,63}$/, 'debe ser un nombre de bucket en minúsculas')
      .default('mercado-imagenes'),
  ),

  // argon2id (research R4): nunca por debajo de los mínimos de OWASP.
  ARGON2_MEMORY_KIB: entero(
    OWASP_ARGON2.memoryKib,
    OWASP_ARGON2.memoryKib,
    `debe ser un entero ≥ ${OWASP_ARGON2.memoryKib} (mínimo de OWASP)`,
  ),
  ARGON2_TIME_COST: entero(
    OWASP_ARGON2.timeCost,
    OWASP_ARGON2.timeCost,
    `debe ser un entero ≥ ${OWASP_ARGON2.timeCost} (mínimo de OWASP)`,
  ),
  ARGON2_PARALLELISM: entero(
    OWASP_ARGON2.parallelism,
    OWASP_ARGON2.parallelism,
    `debe ser un entero ≥ ${OWASP_ARGON2.parallelism} (mínimo de OWASP)`,
  ),

  // Sesiones (research R2, FR-015). Todo en segundos.
  AUTH_ACCESS_TTL_SECONDS: entero(900, 60),
  AUTH_IDLE_ADMIN_SECONDS: entero(1800, 60),
  AUTH_IDLE_DEFAULT_SECONDS: entero(604800, 60),
  AUTH_SESSION_MAX_SECONDS: entero(2592000, 60),
  AUTH_REFRESH_GRACE_SECONDS: entero(20, 0),

  // Bloqueo por email (FR-010, research R5).
  AUTH_LOCK_MAX_FAILURES: entero(5, 1),
  AUTH_LOCK_SECONDS: entero(900, 1),

  // Enlaces de un solo uso (FR-018, FR-021).
  AUTH_ACTIVATION_TTL_SECONDS: entero(259200, 60),
  AUTH_RECOVERY_TTL_SECONDS: entero(1800, 60),

  // Límites por IP (FR-011, research R5): "peticiones/segundos".
  AUTH_RL_REGISTRO: limite('5/3600'),
  AUTH_RL_LOGIN: limite('20/900'),
  AUTH_RL_REFRESH: limite('120/900'),
  AUTH_RL_LOGOUT: limite('60/900'),
  AUTH_RL_RECUPERACION: limite('5/3600'),
  AUTH_RL_TOKEN: limite('10/3600'),
  // Specs 005+006 (IX): lecturas públicas del marketplace y creación de pedidos, por IP.
  MARKETPLACE_RL_PUBLICO: limite('120/60'),
  // Crear pedido: por usuario autenticado (30 cada 15 min) y un tope alto por IP como protección.
  ORDERS_RL_CREAR: limite('30/900'),
  ORDERS_RL_CREAR_IP: limite('300/900'),
  // Spec 011: cotizar el carrito (lectura), por usuario autenticado: 30 por minuto.
  ORDERS_RL_COTIZAR: limite('30/60'),

  // Spec 008: pago con Mercado Pago Checkout Pro. Los secretos no tienen valor por defecto: con
  // MP_MODO=sandbox, si faltan, el arranque falla (superRefine). `deshabilitado` es solo para desarrollo y
  // pruebas: con NODE_ENV=production también falla (un pedido nunca debe quedar sin cobro por una variable olvidada).
  MP_MODO: z.preprocess(
    (value) => (value === '' ? undefined : value),
    z
      .enum(['sandbox', 'deshabilitado'], { error: 'debe ser sandbox o deshabilitado' })
      .default('deshabilitado'),
  ),
  MP_ACCESS_TOKEN: opcional(z.string()),
  MP_WEBHOOK_SECRET: opcional(z.string()),
  MP_NOTIFICATION_URL: opcional(
    urlWithProtocol(['https:', 'http:'], 'debe ser una URL http(s)://'),
  ),
  // Base de la pantalla "Resultado del pago": la API añade `/<pedido>/resultado-pago`
  // (p. ej. http://localhost:3000/pedidos).
  FRONT_URL_PAGO_RESULTADO: opcional(
    urlWithProtocol(['https:', 'http:'], 'debe ser una URL http(s)://'),
  ),
  PAGO_EXPIRACION_MIN: entero(30, 5),
  ENVIO_TARIFA_FIJA: montoEnCentimos(
    '5.00',
    'debe ser un monto en soles con hasta 2 decimales, p. ej. 5.00',
  ),
  // Spec 009: pedidos activos que un repartidor puede llevar a la vez.
  REPARTIDOR_MAX_ACTIVOS: entero(3, 1),
  PLATAFORMA_COMISION_PCT: porcentaje('0', 'debe ser un porcentaje de 0 a 100'),
  PAGOS_RL_WEBHOOK: limite('120/60'),
  // La pantalla "Resultado del pago" verifica cada 3 s hasta 30 s (≈ 11 llamadas por visita): 60 cada 15 min.
  PAGOS_RL_USUARIO: limite('60/900'),

  // Asistente de compras con IA (módulo `ai`). Sin GEMINI_API_KEY la API arranca igual y el asistente responde 503.
  GEMINI_API_KEY: opcional(z.string().min(10, 'parece demasiado corta')),
  GEMINI_MODEL: opcional(z.string().min(3)),

  // Caché del catálogo público en Redis. `off` solo sirve para comparar con y sin caché en las pruebas
  // de carga (docs/cache.md): en producción se deja en `on`.
  CATALOGO_CACHE: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z
      .enum(['on', 'off'], { error: 'debe ser on u off' })
      .default('on')
      .transform((value) => value === 'on'),
  ),

  // Pool de PostgreSQL: una conexión muerta debe fallar rápido (incidente de producción de la 005).
  // Segundos; `idle_timeout` va por debajo del corte por inactividad del pooler de Supabase.
  DB_CONNECT_TIMEOUT_SECONDS: entero(10, 1),
  DB_IDLE_TIMEOUT_SECONDS: entero(20, 1),
  DB_MAX_LIFETIME_SECONDS: entero(1200, 60),
  DB_KEEP_ALIVE_SECONDS: entero(30, 1),
  // Milisegundos; 0 = no se envía. Es un parámetro de arranque: actívalo solo tras comprobar que tu
  // pooler lo acepta (el directo de Supabase sí).
  DB_STATEMENT_TIMEOUT_MS: entero(0, 0),

  // ---- Ajustes para las pruebas de carga LOCALES (spec 013, .env.load). Por defecto, todo igual que antes:
  // en Render no se definen y la API se comporta exactamente como hasta ahora. ----
  // Conexiones del pool de PostgreSQL por proceso (con el cluster local: workers × pool ≤ ~80 de 100).
  DB_POOL_MAX: entero(10, 1),
  // `false` quita la línea de log por petición ([HTTP]) y las de HIT/MISS de la caché del catálogo.
  LOG_REQUESTS: siNo(true),
  // `true` escribe stdout en segundo plano (pino.destination asíncrono) en vez de con escrituras síncronas.
  LOG_ASYNC: siNo(false),
  // `true` agrupa en una sola escritura los comandos Redis del mismo ciclo (ioredis enableAutoPipelining).
  REDIS_AUTO_PIPELINING: siNo(false),
  // `true`: el límite por IP usa EVALSHA (script registrado) en vez de enviar el Lua completo en cada petición.
  RL_EVALSHA: siNo(false),
  // `true`: un acierto de la caché del catálogo se envía tal cual (texto JSON guardado), sin parse + stringify.
  CATALOGO_HIT_CRUDO: siNo(false),
  // Adaptador HTTP de NestJS. `fastify` solo para las pruebas de carga locales y exige ENTORNO_CARGA=true (FR-001).
  HTTP_ADAPTER: z.preprocess(
    (value) => (value === '' || value === undefined ? undefined : value),
    z.enum(['express', 'fastify'], { error: 'debe ser express o fastify' }).default('express'),
  ),
  // Declara el entorno de carga local (.env.load). No puede deducirse de NODE_ENV: ese entorno corre con development.
  ENTORNO_CARGA: siNo(false),
});

const DEV_WEB_URL = 'http://localhost:3000';

export const envSchema = baseSchema
  .superRefine((env, ctx) => {
    const obligatoria = (path: string) =>
      ctx.addIssue({ code: 'custom', path: [path], message: 'falta (obligatoria en producción)' });
    if (env.NODE_ENV === 'production') {
      if (env.CORS_ORIGINS === undefined) obligatoria('CORS_ORIGINS');
      if (env.APP_WEB_URL === undefined) obligatoria('APP_WEB_URL');
      if (env.ORIGIN_SECRET === undefined) obligatoria('ORIGIN_SECRET');
      if (env.ALMACEN_IMAGENES !== 'supabase') {
        ctx.addIssue({
          code: 'custom',
          path: ['ALMACEN_IMAGENES'],
          message: 'debe ser supabase en producción',
        });
      }
    }
    if (env.MP_MODO === 'sandbox') {
      for (const path of [
        'MP_ACCESS_TOKEN',
        'MP_WEBHOOK_SECRET',
        'MP_NOTIFICATION_URL',
        'FRONT_URL_PAGO_RESULTADO',
      ] as const) {
        if (env[path] === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [path],
            message: 'falta (obligatoria con MP_MODO=sandbox)',
          });
        }
      }
    }
    if (env.NODE_ENV === 'production') {
      if (env.MP_MODO === 'deshabilitado') {
        ctx.addIssue({
          code: 'custom',
          path: ['MP_MODO'],
          message: 'no puede ser deshabilitado en producción (debe ser sandbox)',
        });
      }
      if (
        env.MP_NOTIFICATION_URL !== undefined &&
        !env.MP_NOTIFICATION_URL.startsWith('https://')
      ) {
        ctx.addIssue({
          code: 'custom',
          path: ['MP_NOTIFICATION_URL'],
          message: 'debe ser https:// en producción',
        });
      }
    }
    // Fail fast: dos URLs mal puestas dejaron los avisos de pago en 404 y a los clientes en una pantalla inexistente.
    if (
      env.MP_NOTIFICATION_URL !== undefined &&
      new URL(env.MP_NOTIFICATION_URL).pathname.replace(/\/$/, '') !== '/api/v1/payments/webhook'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['MP_NOTIFICATION_URL'],
        message: 'debe terminar en /api/v1/payments/webhook',
      });
    }
    if (
      env.FRONT_URL_PAGO_RESULTADO !== undefined &&
      new URL(env.FRONT_URL_PAGO_RESULTADO).pathname.replace(/\/$/, '') !== '/pedidos'
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['FRONT_URL_PAGO_RESULTADO'],
        message: 'debe terminar en /pedidos',
      });
    }
    // Spec 013, FR-001: Fastify solo en el entorno de carga local, que se declara con ENTORNO_CARGA=true.
    if (env.HTTP_ADAPTER === 'fastify' && !env.ENTORNO_CARGA) {
      ctx.addIssue({
        code: 'custom',
        path: ['HTTP_ADAPTER'],
        message:
          'fastify solo se permite en el entorno de carga local, que se declara con ENTORNO_CARGA=true ' +
          '(lo trae .env.load); en cualquier otro entorno quita HTTP_ADAPTER o usa express',
      });
    }
    if (env.EMAIL_PROVIDER === 'brevo') {
      for (const path of ['BREVO_API_KEY', 'EMAIL_FROM'] as const) {
        if (env[path] === undefined) {
          ctx.addIssue({
            code: 'custom',
            path: [path],
            message: 'falta (obligatoria con EMAIL_PROVIDER=brevo)',
          });
        }
      }
    }
  })
  .transform((env) => ({
    ...env,
    CORS_ORIGINS: env.CORS_ORIGINS ?? DEV_ORIGINS,
    APP_WEB_URL: new URL(env.APP_WEB_URL ?? DEV_WEB_URL).origin,
  }));

export type AppConfig = z.infer<typeof envSchema>;

/** Error de configuración. Su mensaje solo nombra variables, nunca incluye sus valores. */
export class ConfigValidationError extends Error {
  constructor(readonly problems: string[]) {
    super(
      `Configuración inválida. Revisa las variables de entorno (apps/api/.env en local):\n` +
        problems.map((problem) => `  - ${problem}`).join('\n'),
    );
    this.name = 'ConfigValidationError';
  }
}

export function parseEnv(env: Record<string, string | undefined>): AppConfig {
  const result = envSchema.safeParse(env);
  if (result.success) {
    return result.data;
  }
  // Solo se usan la ruta y el mensaje de cada problema; `issue.input` puede contener el valor.
  const problems = result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
  throw new ConfigValidationError(problems);
}
