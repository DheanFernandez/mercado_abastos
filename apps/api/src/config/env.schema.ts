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

export const envSchema = z.object({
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
});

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
