import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from './../src/app.module.js';
import { APP_CONFIG } from './../src/config/config.module.js';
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

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(APP_CONFIG)
      .useValue({})
      .overrideProvider(PG_CLIENT)
      .useValue({ end: vi.fn() })
      .overrideProvider(DATABASE)
      .useValue(db)
      .overrideProvider(REDIS)
      .useValue(redis)
      .compile();

    app = moduleFixture.createNestApplication();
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
});
