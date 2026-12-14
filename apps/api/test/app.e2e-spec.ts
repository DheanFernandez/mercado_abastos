import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './../src/app.module.js';
import { configurarApp } from './../src/app.setup.js';
import { APP_CONFIG } from './../src/config/config.module.js';
import { parseEnv } from './../src/config/env.schema.js';
import { DATABASE, PG_CLIENT } from './../src/database/database.module.js';
import { REDIS } from './../src/redis/redis.module.js';

// Dependencias simuladas: estas pruebas no necesitan BD, Redis ni archivo .env.
const db = { execute: vi.fn() };
const redis = { ping: vi.fn(), status: 'wait', disconnect: vi.fn() };

describe('Health (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    db.execute.mockResolvedValue([]);
    redis.ping.mockResolvedValue('PONG');

    const config = parseEnv(process.env);
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(APP_CONFIG)
      .useValue(config)
      .overrideProvider(PG_CLIENT)
      .useValue({ end: vi.fn() })
      .overrideProvider(DATABASE)
      .useValue(db)
      .overrideProvider(REDIS)
      .useValue(redis)
      .compile();

    app = moduleFixture.createNestApplication<NestExpressApplication>();
    await configurarApp(app as NestExpressApplication, config);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('/health (GET)', () => {
    return request(app.getHttpServer()).get('/health').expect(200).expect({ status: 'ok' });
  });

  it('/health/ready (GET) responde 200 si todo funciona', async () => {
    const response = await request(app.getHttpServer()).get('/health/ready').expect(200);
    expect(response.body.status).toBe('ok');
  });

  it('/health/ready (GET) responde 503 si la BD falla', async () => {
    db.execute.mockRejectedValue(new Error('connection refused'));

    const response = await request(app.getHttpServer()).get('/health/ready').expect(503);

    expect(response.body).toMatchObject({
      status: 'error',
      checks: { database: { status: 'error' }, redis: { status: 'ok' } },
    });
    expect(JSON.stringify(response.body)).not.toContain('connection refused');
  });

  it('/health queda fuera de /api/v1', async () => {
    await request(app.getHttpServer()).get('/api/v1/health').expect(404);
  });

  it('ADR-004 una ruta inexistente de /api/v1 responde 404 con el formato uniforme y no-store', async () => {
    const response = await request(app.getHttpServer())
      .get('/api/v1/no-existe')
      .set('X-Request-Id', 'prueba-123')
      .expect(404);

    expect(response.body).toEqual({
      statusCode: 404,
      code: 'NO_ENCONTRADO',
      message: expect.any(String),
    });
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-request-id']).toBe('prueba-123');
  });

  it('ADR-004 un JSON mal formado en /api/v1 responde 400 VALIDACION', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/no-existe')
      .set('Content-Type', 'application/json')
      .send('{"mal": ')
      .expect(400);

    expect(response.body).toMatchObject({ statusCode: 400, code: 'VALIDACION' });
  });

  it('VII Swagger se publica en /api/docs', async () => {
    const response = await request(app.getHttpServer()).get('/api/docs').expect(200);
    expect(response.text).toContain('swagger');
  });

  it('VII el documento OpenAPI publica register y login con el esquema de @mercado/shared', async () => {
    const { body } = await request(app.getHttpServer()).get('/api/docs-json').expect(200);

    const registro = body.paths['/api/v1/auth/register'].post;
    expect(registro.operationId).toBe('registrar');
    expect(registro.requestBody.content['application/json'].schema).toMatchObject({
      type: 'object',
      required: expect.arrayContaining(['name', 'email', 'phone', 'password']),
    });
    expect(Object.keys(registro.responses)).toEqual(
      expect.arrayContaining(['201', '400', '409', '429']),
    );
    expect(body.paths['/api/v1/auth/login'].post.operationId).toBe('iniciarSesion');
  });
});
