import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module.js';
import { configurarApp } from './app.setup.js';
import { LoggerSeguro } from './common/logging/logger-seguro.js';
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
  // LoggerSeguro redacta contraseñas, tokens y cookies de todo lo que se escribe (FR-037).
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: new LoggerSeguro(),
  });
  configurarApp(app, config);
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
