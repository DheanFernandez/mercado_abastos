import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ConfigValidationError, parseEnv } from './config/env.schema.js';

// En local se cargan las variables de apps/api/.env (resuelto desde dist/, sin depender del
// directorio actual). En Render no existe: las variables llegan del entorno.
// loadEnvFile no sobrescribe las variables que ya existen.
const envFile = fileURLToPath(new URL('../.env', import.meta.url));
if (existsSync(envFile)) {
  process.loadEnvFile(envFile);
}

async function bootstrap() {
  // Falla rápido y con un mensaje claro antes de crear conexiones.
  const config = parseEnv(process.env);
  const app = await NestFactory.create(AppModule);
  app.enableCors({ origin: config.CORS_ORIGINS });
  app.enableShutdownHooks();
  // 0.0.0.0 para aceptar conexiones desde fuera del contenedor (Render asigna PORT).
  await app.listen(config.PORT, '0.0.0.0');
}

try {
  await bootstrap();
} catch (error) {
  if (error instanceof ConfigValidationError) {
    console.error(error.message);
    process.exit(1);
  }
  throw error;
}
