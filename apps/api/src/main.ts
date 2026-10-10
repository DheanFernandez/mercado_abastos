import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ConfigValidationError, parseEnv } from './config/env.schema.js';

// En local se cargan las variables de apps/api/.env; en Render llegan como variables de entorno.
// loadEnvFile no sobrescribe las variables que ya existen.
try {
  process.loadEnvFile('.env');
} catch {
  // Sin archivo .env: se usan solo las variables del entorno.
}

async function bootstrap() {
  // Falla rápido y con un mensaje claro antes de crear conexiones.
  const config = parseEnv(process.env);
  const app = await NestFactory.create(AppModule);
  app.enableShutdownHooks();
  await app.listen(config.PORT);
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
