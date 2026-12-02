import type { NestExpressApplication } from '@nestjs/platform-express';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { AppConfig } from './config/env.schema.js';
import { contextoPeticionMiddleware } from './common/http/contexto-peticion.js';
import { HttpExceptionFilter, PREFIJO_API } from './common/http/http-exception.filter.js';
import { noStoreMiddleware } from './common/http/no-store.middleware.js';
import { registroPeticionesMiddleware } from './common/http/registro-peticiones.middleware.js';
import { requestIdMiddleware } from './common/http/request-id.middleware.js';
import { AccesoDenegadoFilter } from './modules/auth/presentation/filters/acceso-denegado.filter.js';

/**
 * Configuración HTTP común de la API (research R3 y R12). La usan `main.ts` y las pruebas de
 * integración, para que ambos arranquen exactamente la misma aplicación.
 */
export function configurarApp(app: NestExpressApplication, config: AppConfig): void {
  // Render pone un proxy delante: 1 salto de confianza para que `req.ip` sea la IP que él ve.
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(requestIdMiddleware);
  app.use(contextoPeticionMiddleware(config.ORIGIN_SECRET));
  app.use(registroPeticionesMiddleware);
  app.use(PREFIJO_API, noStoreMiddleware);

  // El health check de Render y la página de estado siguen en /health (ADR-005).
  app.setGlobalPrefix(PREFIJO_API.slice(1), { exclude: ['health', 'health/ready'] });
  // Nest elige el último filtro global registrado que encaja con la excepción. Por eso el filtro
  // específico de 403 por rol (que audita, FR-032) va después del general.
  app.useGlobalFilters(new HttpExceptionFilter(), app.get(AccesoDenegadoFilter));

  // /api/v1 se consume por el rewrite de la web (mismo origen). CORS solo para /health y Swagger,
  // sin credenciales: las cookies nunca viajan entre orígenes.
  app.enableCors({ origin: config.CORS_ORIGINS, credentials: false });

  const documento = new DocumentBuilder()
    .setTitle('AyacuchoMarket API')
    .setDescription('AyacuchoMarket – Mercado de abastos en línea')
    .setVersion('1.0.0')
    .addBearerAuth()
    .build();
  SwaggerModule.setup('api/docs', app, () => SwaggerModule.createDocument(app, documento));
}
