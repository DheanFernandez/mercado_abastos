import type { INestApplication } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { FastifyAdapter, type NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyCookie from '@fastify/cookie';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import cookieParser from 'cookie-parser';
import type { NextFunction, Request, Response } from 'express';
import type { AppConfig } from './config/env.schema.js';
import { contextoPeticionMiddleware } from './common/http/contexto-peticion.js';
import { HttpExceptionFilter, PREFIJO_API } from './common/http/http-exception.filter.js';
import { noStoreMiddleware } from './common/http/no-store.middleware.js';
import { registroPeticionesMiddleware } from './common/http/registro-peticiones.middleware.js';
import { requestIdMiddleware } from './common/http/request-id.middleware.js';
import { AccesoDenegadoFilter } from './modules/auth/presentation/filters/acceso-denegado.filter.js';

/** Igual que el límite por defecto de body-parser en Express ('100kb'). */
const LIMITE_CUERPO_BYTES = 100 * 1024;

/**
 * Adaptador HTTP según HTTP_ADAPTER. `express` (por defecto, el de producción) devuelve `undefined` y NestJS
 * usa Express como siempre. `fastify` (solo pruebas de carga locales, spec 013) se configura para
 * comportarse como Express en lo que la API usa: `trust proxy` de 1 salto, rutas sin distinguir mayúsculas
 * ni barra final, el mismo límite de cuerpo y sin tope propio de longitud de parámetro (Express no lo tiene:
 * una ruta larga debe llegar al guard y no cortarse con 414).
 */
export function crearAdaptadorHttp(
  config: Pick<AppConfig, 'HTTP_ADAPTER'>,
): FastifyAdapter | undefined {
  if (config.HTTP_ADAPTER !== 'fastify') return undefined;
  return new FastifyAdapter({
    // Igual que `trust proxy = 1` de Express (proxy-addr): se confía solo en el primer salto.
    trustProxy: (_direccion: string, salto: number) => salto < 1,
    bodyLimit: LIMITE_CUERPO_BYTES,
    routerOptions: { caseSensitive: false, ignoreTrailingSlash: true, maxParamLength: 16_384 },
  });
}

/**
 * Configuración HTTP común de la API (research R3 y R12). La usan `main.ts` y las pruebas de
 * integración, para que ambos arranquen exactamente la misma aplicación.
 */
export async function configurarApp(app: INestApplication, config: AppConfig): Promise<void> {
  // Se decide por el adaptador real de la app (una prueba puede crear la suya con Express), no por la variable.
  if (app.getHttpAdapter().getType() === 'fastify') {
    await configurarFastify(app as NestFastifyApplication, config);
  } else {
    configurarExpress(app as NestExpressApplication, config);
  }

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

/** Express (producción): exactamente la configuración de siempre. */
function configurarExpress(app: NestExpressApplication, config: AppConfig): void {
  // Render pone un proxy delante: 1 salto de confianza para que `req.ip` sea la IP que él ve.
  app.set('trust proxy', 1);
  app.use(cookieParser());
  app.use(requestIdMiddleware);
  app.use(contextoPeticionMiddleware(config.ORIGIN_SECRET));
  // LOG_REQUESTS=false (solo pruebas de carga locales) quita la línea por petición: es una escritura por petición.
  if (config.LOG_REQUESTS) app.use(registroPeticionesMiddleware);
  app.use(PREFIJO_API, noStoreMiddleware);
}

/** `/api/v1` y todo lo que cuelga de él, como `app.use(PREFIJO_API, …)` de Express. */
function bajoPrefijoApi(url: string): boolean {
  return (
    url === PREFIJO_API || url.startsWith(`${PREFIJO_API}/`) || url.startsWith(`${PREFIJO_API}?`)
  );
}

/**
 * Fastify (solo pruebas de carga locales). Los mismos middlewares, en el mismo orden, se ejecutan en un
 * hook `onRequest` sobre la petición de Fastify (que tiene headers, method, url, originalUrl e ip con
 * trustProxy) y la respuesta nativa de Node (setHeader, statusCode, evento finish). Lo que dejan en la petición
 * (`requestId`, `contexto`) lo leen después los guards y decoradores, que reciben esa misma petición.
 */
async function configurarFastify(app: NestFastifyApplication, config: AppConfig): Promise<void> {
  await app.register(fastifyCookie);
  const fastify = app.getHttpAdapter().getInstance();
  fastify.decorateRequest('requestId', undefined);
  fastify.decorateRequest('contexto', undefined);
  fastify.decorateRequest('usuario', undefined);

  // Como body-parser de Express: un cuerpo JSON vacío es `{}`; uno mal formado es un 400 (que el filtro
  // global convierte en VALIDACION, igual que con Express).
  fastify.removeContentTypeParser('application/json');
  fastify.addContentTypeParser(
    'application/json',
    { parseAs: 'string', bodyLimit: LIMITE_CUERPO_BYTES },
    (_req, cuerpo, hecho) => {
      const texto = typeof cuerpo === 'string' ? cuerpo : cuerpo.toString('utf8');
      if (texto.trim() === '') {
        hecho(null, {});
        return;
      }
      try {
        hecho(null, JSON.parse(texto));
      } catch {
        // Misma forma que el error de body-parser (status + type): el filtro global lo trata igual que con Express.
        const error = new Error('JSON mal formado') as Error & { status: number; type: string };
        error.status = 400;
        error.type = 'entity.parse.failed';
        hecho(error, undefined);
      }
    },
  );

  const contexto = contextoPeticionMiddleware(config.ORIGIN_SECRET);
  const nada: NextFunction = () => {};
  fastify.addHook('onRequest', (request, reply, done) => {
    const req = request as unknown as Request;
    const res = reply.raw as unknown as Response;
    requestIdMiddleware(req, res, nada);
    contexto(req, res, nada);
    if (config.LOG_REQUESTS) registroPeticionesMiddleware(req, res, nada);
    if (bajoPrefijoApi(request.url)) noStoreMiddleware(req, res, nada);
    done();
  });
}
