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
