import { ConfigValidationError, parseEnv } from './env.schema.js';

const valid = {
  PORT: '4000',
  DATABASE_URL: 'postgresql://postgres.ref:clave-db@aws-0.pooler.supabase.com:5432/postgres',
  REDIS_URL: 'rediss://default:clave-redis@example.upstash.io:6379',
  JWT_SECRET: 'x'.repeat(32),
  SUPABASE_URL: 'https://ref.supabase.co',
  SUPABASE_ANON_KEY: 'anon',
  SUPABASE_SERVICE_ROLE_KEY: 'service',
};

function problemsFor(env: Record<string, string | undefined>): ConfigValidationError {
  try {
    parseEnv(env);
  } catch (error) {
    if (error instanceof ConfigValidationError) return error;
    throw error;
  }
  throw new Error('se esperaba ConfigValidationError');
}

describe('parseEnv', () => {
  it('acepta una configuración completa y convierte PORT a número', () => {
    expect(parseEnv(valid).PORT).toBe(4000);
  });

  it('usa el puerto 4000 si PORT está vacío', () => {
    expect(parseEnv({ ...valid, PORT: '' }).PORT).toBe(4000);
  });

  it('nombra cada variable que falta o está vacía', () => {
    const error = problemsFor({ ...valid, DATABASE_URL: undefined, REDIS_URL: '' });

    expect(error.message).toContain('DATABASE_URL: falta');
    expect(error.message).toContain('REDIS_URL: falta');
  });

  it('en desarrollo permite http://localhost:3000 si CORS_ORIGINS no está definida', () => {
    expect(parseEnv(valid).CORS_ORIGINS).toEqual(['http://localhost:3000']);
  });

  it('separa CORS_ORIGINS por comas y quita la barra final', () => {
    const config = parseEnv({
      ...valid,
      CORS_ORIGINS: 'https://mercado.vercel.app/, https://mercado.pe',
    });

    expect(config.CORS_ORIGINS).toEqual(['https://mercado.vercel.app', 'https://mercado.pe']);
  });

  it('exige CORS_ORIGINS en producción', () => {
    const error = problemsFor({ ...valid, NODE_ENV: 'production' });

    expect(error.message).toContain('CORS_ORIGINS: falta (obligatoria en producción)');
  });

  it('rechaza orígenes con ruta o sin esquema http(s)', () => {
    expect(problemsFor({ ...valid, CORS_ORIGINS: 'https://mercado.pe/app' }).message).toContain(
      'CORS_ORIGINS',
    );
    expect(problemsFor({ ...valid, CORS_ORIGINS: 'mercado.pe' }).message).toContain('CORS_ORIGINS');
  });

  it('nunca incluye el valor de una variable inválida en el mensaje', () => {
    const error = problemsFor({
      ...valid,
      DATABASE_URL: 'mysql://root:clave-db@localhost/db',
      JWT_SECRET: 'corta-y-secreta',
    });

    expect(error.message).toContain('DATABASE_URL');
    expect(error.message).toContain('JWT_SECRET: debe tener al menos 32 caracteres');
    expect(error.message).not.toContain('clave-db');
    expect(error.message).not.toContain('corta-y-secreta');
  });
});

describe('parseEnv: CATALOGO_CACHE (pruebas de carga)', () => {
  it('por defecto la caché del catálogo está activa; off la desactiva; otro valor se rechaza', () => {
    expect(parseEnv(valid).CATALOGO_CACHE).toBe(true);
    expect(parseEnv({ ...valid, CATALOGO_CACHE: '' }).CATALOGO_CACHE).toBe(true);
    expect(parseEnv({ ...valid, CATALOGO_CACHE: 'on' }).CATALOGO_CACHE).toBe(true);
    expect(parseEnv({ ...valid, CATALOGO_CACHE: 'off' }).CATALOGO_CACHE).toBe(false);
    expect(problemsFor({ ...valid, CATALOGO_CACHE: 'no' }).problems).toEqual([
      'CATALOGO_CACHE: debe ser on u off',
    ]);
  });
});

describe('parseEnv: HTTP_ADAPTER y ENTORNO_CARGA (spec 013)', () => {
  const MENSAJE_FASTIFY =
    'HTTP_ADAPTER: fastify solo se permite en el entorno de carga local, que se declara con ENTORNO_CARGA=true ' +
    '(lo trae .env.load); en cualquier otro entorno quita HTTP_ADAPTER o usa express';

  it('FR-001 HTTP_ADAPTER=fastify sin ENTORNO_CARGA=true no arranca y el error explica por qué', () => {
    for (const marca of [undefined, '', 'false']) {
      expect(
        problemsFor({ ...valid, HTTP_ADAPTER: 'fastify', ENTORNO_CARGA: marca }).problems,
      ).toEqual([MENSAJE_FASTIFY]);
    }
    // También como el entorno de carga real (NODE_ENV=development) y en producción.
    for (const NODE_ENV of ['development', 'production']) {
      expect(problemsFor({ ...valid, NODE_ENV, HTTP_ADAPTER: 'fastify' }).problems).toContain(
        MENSAJE_FASTIFY,
      );
    }
  });

  it('FR-001 HTTP_ADAPTER=fastify con ENTORNO_CARGA=true arranca con Fastify', () => {
    const config = parseEnv({
      ...valid,
      NODE_ENV: 'development',
      HTTP_ADAPTER: 'fastify',
      ENTORNO_CARGA: 'true',
    });
    expect(config.HTTP_ADAPTER).toBe('fastify');
    expect(config.ENTORNO_CARGA).toBe(true);
  });

  it('FR-001 con HTTP_ADAPTER=express o sin la variable arranca con Express, con o sin la marca', () => {
    for (const HTTP_ADAPTER of [undefined, '', 'express']) {
      for (const ENTORNO_CARGA of [undefined, '', 'false', 'true']) {
        expect(parseEnv({ ...valid, HTTP_ADAPTER, ENTORNO_CARGA }).HTTP_ADAPTER).toBe('express');
      }
    }
    expect(parseEnv(valid).ENTORNO_CARGA).toBe(false);
  });

  it('FR-001 ENTORNO_CARGA solo admite true o false', () => {
    expect(problemsFor({ ...valid, ENTORNO_CARGA: 'si' }).problems).toEqual([
      'ENTORNO_CARGA: debe ser true o false',
    ]);
  });
});

describe('parseEnv: almacenamiento de imágenes (spec 003)', () => {
  const produccion = {
    ...valid,
    NODE_ENV: 'production',
    CORS_ORIGINS: 'https://mercado.vercel.app',
    APP_WEB_URL: 'https://mercado.vercel.app',
    ORIGIN_SECRET: 's'.repeat(32),
    // Spec 008: en producción el pago es obligatorio.
    MP_MODO: 'sandbox',
    MP_ACCESS_TOKEN: 'TEST-1234567890123456-x',
    MP_WEBHOOK_SECRET: 'whsec',
    MP_NOTIFICATION_URL: 'https://api.mercado.pe/api/v1/payments/webhook',
    FRONT_URL_PAGO_RESULTADO: 'https://mercado.vercel.app/pedidos',
  };

  it('R4 por defecto usa el doble en memoria y el bucket mercado-imagenes', () => {
    const config = parseEnv(valid);
    expect(config.ALMACEN_IMAGENES).toBe('memoria');
    expect(config.STORAGE_BUCKET).toBe('mercado-imagenes');
  });

  it('R4 en producción exige ALMACEN_IMAGENES=supabase', () => {
    expect(problemsFor(produccion).message).toContain(
      'ALMACEN_IMAGENES: debe ser supabase en producción',
    );
    expect(problemsFor({ ...produccion, ALMACEN_IMAGENES: 'memoria' }).message).toContain(
      'ALMACEN_IMAGENES: debe ser supabase en producción',
    );
    expect(parseEnv({ ...produccion, ALMACEN_IMAGENES: 'supabase' }).ALMACEN_IMAGENES).toBe(
      'supabase',
    );
  });

  it('R4 rechaza un valor desconocido y un nombre de bucket inválido', () => {
    expect(problemsFor({ ...valid, ALMACEN_IMAGENES: 's3' }).message).toContain('ALMACEN_IMAGENES');
    expect(problemsFor({ ...valid, STORAGE_BUCKET: 'Mi Bucket' }).message).toContain(
      'STORAGE_BUCKET',
    );
  });
});

describe('parseEnv: variables de la spec 001', () => {
  const produccion = {
    ...valid,
    NODE_ENV: 'production',
    CORS_ORIGINS: 'https://mercado.vercel.app',
    APP_WEB_URL: 'https://mercado.vercel.app',
    ORIGIN_SECRET: 's'.repeat(32),
    ALMACEN_IMAGENES: 'supabase',
    // Spec 008: en producción el pago es obligatorio.
    MP_MODO: 'sandbox',
    MP_ACCESS_TOKEN: 'TEST-1234567890123456-x',
    MP_WEBHOOK_SECRET: 'whsec',
    MP_NOTIFICATION_URL: 'https://api.mercado.pe/api/v1/payments/webhook',
    FRONT_URL_PAGO_RESULTADO: 'https://mercado.vercel.app/pedidos',
  };

  it('R2/R5 aplica valores por defecto a AUTH_* (TTL, inactividad admin 1800 s y resto 604800 s, máximo 30 días, 5 fallos, 15 min y los seis límites por IP: registro 5/h, login 20/15 min, refresh 120/15 min, logout 60/15 min, recuperación 5/h, activación y restablecimiento 10/h)', () => {
    const config = parseEnv(valid);

    expect(config).toMatchObject({
      AUTH_ACCESS_TTL_SECONDS: 900,
      AUTH_IDLE_ADMIN_SECONDS: 1800,
      AUTH_IDLE_DEFAULT_SECONDS: 604800,
      AUTH_SESSION_MAX_SECONDS: 2592000,
      AUTH_REFRESH_GRACE_SECONDS: 20,
      AUTH_LOCK_MAX_FAILURES: 5,
      AUTH_LOCK_SECONDS: 900,
      AUTH_ACTIVATION_TTL_SECONDS: 259200,
      AUTH_RECOVERY_TTL_SECONDS: 1800,
      AUTH_RL_REGISTRO: { max: 5, ventanaSegundos: 3600 },
      AUTH_RL_LOGIN: { max: 20, ventanaSegundos: 900 },
      AUTH_RL_REFRESH: { max: 120, ventanaSegundos: 900 },
      AUTH_RL_LOGOUT: { max: 60, ventanaSegundos: 900 },
      AUTH_RL_RECUPERACION: { max: 5, ventanaSegundos: 3600 },
      AUTH_RL_TOKEN: { max: 10, ventanaSegundos: 3600 },
      MARKETPLACE_RL_PUBLICO: { max: 120, ventanaSegundos: 60 },
      ORDERS_RL_CREAR: { max: 30, ventanaSegundos: 900 },
      ORDERS_RL_CREAR_IP: { max: 300, ventanaSegundos: 900 },
      ORDERS_RL_COTIZAR: { max: 30, ventanaSegundos: 60 },
      DB_CONNECT_TIMEOUT_SECONDS: 10,
      DB_IDLE_TIMEOUT_SECONDS: 20,
      DB_MAX_LIFETIME_SECONDS: 1200,
      DB_KEEP_ALIVE_SECONDS: 30,
      DB_STATEMENT_TIMEOUT_MS: 0,
      ARGON2_MEMORY_KIB: 19456,
      ARGON2_TIME_COST: 2,
      ARGON2_PARALLELISM: 1,
      EMAIL_PROVIDER: 'console',
      COOKIE_SECURE: true,
      APP_WEB_URL: 'http://localhost:3000',
    });
  });

  it('R2/R5 permite cambiar los valores sin tocar el código', () => {
    const config = parseEnv({
      ...valid,
      AUTH_IDLE_ADMIN_SECONDS: '600',
      AUTH_RL_LOGIN: '50/60',
      COOKIE_SECURE: 'false',
    });

    expect(config.AUTH_IDLE_ADMIN_SECONDS).toBe(600);
    expect(config.AUTH_RL_LOGIN).toEqual({ max: 50, ventanaSegundos: 60 });
    expect(config.COOKIE_SECURE).toBe(false);
    expect(problemsFor({ ...valid, AUTH_RL_LOGIN: '20' }).message).toContain('AUTH_RL_LOGIN');
    expect(problemsFor({ ...valid, AUTH_LOCK_SECONDS: '0' }).message).toContain(
      'AUTH_LOCK_SECONDS',
    );
  });

  it('R4 rechaza ARGON2_* por debajo del mínimo de OWASP', () => {
    const error = problemsFor({
      ...valid,
      ARGON2_MEMORY_KIB: '19455',
      ARGON2_TIME_COST: '1',
      ARGON2_PARALLELISM: '0',
    });

    expect(error.message).toContain('ARGON2_MEMORY_KIB');
    expect(error.message).toContain('ARGON2_TIME_COST');
    expect(error.message).toContain('ARGON2_PARALLELISM');
    expect(parseEnv({ ...valid, ARGON2_MEMORY_KIB: '65536' }).ARGON2_MEMORY_KIB).toBe(65536);
  });

  it('R7 EMAIL_PROVIDER=brevo exige BREVO_API_KEY y EMAIL_FROM', () => {
    const error = problemsFor({ ...valid, EMAIL_PROVIDER: 'brevo' });

    expect(error.message).toContain('BREVO_API_KEY');
    expect(error.message).toContain('EMAIL_FROM');
    expect(
      parseEnv({
        ...valid,
        EMAIL_PROVIDER: 'brevo',
        BREVO_API_KEY: 'xkeysib-clave',
        EMAIL_FROM: 'avisos@mercado.pe',
      }).EMAIL_FROM_NAME,
    ).toBe('AyacuchoMarket');
    expect(problemsFor({ ...valid, EMAIL_PROVIDER: 'smtp' }).message).toContain('EMAIL_PROVIDER');
  });

  it('R3 APP_WEB_URL y ORIGIN_SECRET (≥ 32) obligatorias en producción', () => {
    expect(parseEnv(produccion).APP_WEB_URL).toBe('https://mercado.vercel.app');

    const error = problemsFor({ ...produccion, APP_WEB_URL: undefined, ORIGIN_SECRET: '' });
    expect(error.message).toContain('APP_WEB_URL: falta (obligatoria en producción)');
    expect(error.message).toContain('ORIGIN_SECRET: falta (obligatoria en producción)');

    expect(problemsFor({ ...produccion, ORIGIN_SECRET: 'corto' }).message).toContain(
      'ORIGIN_SECRET: debe tener al menos 32 caracteres',
    );
    expect(problemsFor({ ...valid, APP_WEB_URL: 'https://mercado.pe/app' }).message).toContain(
      'APP_WEB_URL',
    );
    // En desarrollo ORIGIN_SECRET es opcional.
    expect(parseEnv(valid).ORIGIN_SECRET).toBeUndefined();
  });

  it('el mensaje de error no incluye valores de las variables', () => {
    const error = problemsFor({
      ...produccion,
      ORIGIN_SECRET: 'secreto-origen-corto',
      EMAIL_PROVIDER: 'brevo',
      EMAIL_FROM: 'no-es-email-secreto',
      AUTH_RL_LOGIN: 'valor-secreto-raro',
    });

    expect(error.message).not.toContain('secreto-origen-corto');
    expect(error.message).not.toContain('no-es-email-secreto');
    expect(error.message).not.toContain('valor-secreto-raro');
  });
});

describe('parseEnv: pago con Mercado Pago (spec 008)', () => {
  const sandbox = {
    ...valid,
    MP_MODO: 'sandbox',
    MP_ACCESS_TOKEN: 'TEST-1234567890123456-secreto',
    MP_WEBHOOK_SECRET: 'whsec-secreto-de-prueba',
    MP_NOTIFICATION_URL: 'https://api.ejemplo.pe/api/v1/payments/webhook',
    FRONT_URL_PAGO_RESULTADO: 'http://localhost:3000/pedidos',
  };

  it('FR-019 por defecto el pago está deshabilitado y los valores por defecto son los de la spec', () => {
    const config = parseEnv(valid);
    expect(config.MP_MODO).toBe('deshabilitado');
    expect(config.PAGO_EXPIRACION_MIN).toBe(30);
    expect(config.ENVIO_TARIFA_FIJA).toBe(500);
    expect(config.PLATAFORMA_COMISION_PCT).toBe(0);
    expect(config.PAGOS_RL_WEBHOOK).toEqual({ max: 120, ventanaSegundos: 60 });
  });

  it('FR-019 con MP_MODO=sandbox faltan las variables: el error las nombra y no incluye valores', () => {
    const error = problemsFor({
      ...valid,
      MP_MODO: 'sandbox',
      MP_ACCESS_TOKEN: 'TEST-123456789012345678-x',
    });
    for (const nombre of ['MP_WEBHOOK_SECRET', 'MP_NOTIFICATION_URL', 'FRONT_URL_PAGO_RESULTADO']) {
      expect(error.message).toContain(`${nombre}: falta (obligatoria con MP_MODO=sandbox)`);
    }
    expect(error.message).not.toContain('MP_ACCESS_TOKEN');
    expect(error.message).not.toContain('TEST-123456789012345678-x');
  });

  it('acepta la configuración sandbox completa', () => {
    expect(parseEnv(sandbox).MP_MODO).toBe('sandbox');
  });

  it('en producción MP_MODO=deshabilitado falla el arranque y la URL del webhook debe ser https', () => {
    const produccion = {
      ...sandbox,
      NODE_ENV: 'production',
      CORS_ORIGINS: 'https://mercado.vercel.app',
      APP_WEB_URL: 'https://mercado.vercel.app',
      ORIGIN_SECRET: 'o'.repeat(32),
      ALMACEN_IMAGENES: 'supabase',
    };
    expect(parseEnv(produccion).MP_MODO).toBe('sandbox');
    expect(problemsFor({ ...produccion, MP_MODO: 'deshabilitado' }).message).toContain(
      'MP_MODO: no puede ser deshabilitado en producción',
    );
    expect(
      problemsFor({ ...produccion, MP_NOTIFICATION_URL: 'http://api.ejemplo.pe/x' }).message,
    ).toContain('MP_NOTIFICATION_URL: debe ser https:// en producción');
  });

  it('fail fast: MP_NOTIFICATION_URL debe terminar en /api/v1/payments/webhook y FRONT_URL_PAGO_RESULTADO en /pedidos', () => {
    expect(
      problemsFor({ ...sandbox, MP_NOTIFICATION_URL: 'https://api.ejemplo.pe/payments/webhook' })
        .message,
    ).toContain('MP_NOTIFICATION_URL: debe terminar en /api/v1/payments/webhook');
    expect(
      problemsFor({ ...sandbox, FRONT_URL_PAGO_RESULTADO: 'http://localhost:3000' }).message,
    ).toContain('FRONT_URL_PAGO_RESULTADO: debe terminar en /pedidos');
    expect(
      parseEnv({ ...sandbox, FRONT_URL_PAGO_RESULTADO: 'http://localhost:3000/pedidos/' })
        .FRONT_URL_PAGO_RESULTADO,
    ).toBeDefined();
  });

  it('FR-002 valida la tarifa de envío, la comisión y la expiración', () => {
    expect(parseEnv({ ...valid, ENVIO_TARIFA_FIJA: '7.5' }).ENVIO_TARIFA_FIJA).toBe(750);
    expect(parseEnv({ ...valid, PLATAFORMA_COMISION_PCT: '2.5' }).PLATAFORMA_COMISION_PCT).toBe(
      2.5,
    );
    expect(problemsFor({ ...valid, ENVIO_TARIFA_FIJA: '-1' }).message).toContain(
      'ENVIO_TARIFA_FIJA',
    );
    expect(problemsFor({ ...valid, PLATAFORMA_COMISION_PCT: '101' }).message).toContain(
      'PLATAFORMA_COMISION_PCT',
    );
    expect(problemsFor({ ...valid, PAGO_EXPIRACION_MIN: '2' }).message).toContain(
      'PAGO_EXPIRACION_MIN',
    );
  });
});
