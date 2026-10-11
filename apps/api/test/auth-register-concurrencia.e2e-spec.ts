import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

describe('registro concurrente', () => {
  let t: AppPrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-003 10 registros simultáneos con variantes del mismo email crean exactamente una cuenta y el resto recibe EMAIL_EN_USO', async () => {
    const base = `concurrente-${randomUUID()}@mail.com`;
    const variantes = [
      base,
      base.toUpperCase(),
      `  ${base}`,
      `${base}  `,
      base.replace(/^c/, 'C'),
      base.replace('@mail', '@MAIL'),
      ` ${base.toUpperCase()} `,
      base.replace('.com', '.COM'),
      base,
      base.toUpperCase(),
    ];

    const respuestas = await Promise.all(
      variantes.map((email) =>
        request(t.http)
          .post('/api/v1/auth/register')
          .set(desdeIp(ipAleatoria()))
          .send({ name: 'Ana Quispe', email, phone: '987654321', password: 'clave-segura' }),
      ),
    );

    const estados = respuestas.map((r) => r.status).sort((a, b) => a - b);
    expect(estados).toEqual([201, 409, 409, 409, 409, 409, 409, 409, 409, 409]);
    for (const r of respuestas.filter((r) => r.status === 409)) {
      expect(r.body.code).toBe('EMAIL_EN_USO');
    }
    const [{ total }] = await t.sql`select count(*)::int as total from users where email = ${base}`;
    expect(total).toBe(1);
    const [{ registros }] = await t.sql`
      select count(*)::int as registros from audit_log a join users u on a.entity_id = u.id::text
      where a.action = 'REGISTRO' and u.email = ${base}`;
    expect(registros).toBe(1);
  });
});
