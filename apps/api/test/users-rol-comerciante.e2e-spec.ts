import request from 'supertest';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, crearPuesto, crearSector } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// FR-016 / SC-010: condición previa de la 002 sobre el cambio de rol de la 001 (FR-024).

describe('FR-016 cambio de rol de un comerciante con puestos', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-016 SC-010 un comerciante con puestos no cambia de rol: 409 COMERCIANTE_CON_PUESTOS, sin cambios ni sesiones cerradas; tras quitarle los puestos, sí', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const sector = await crearSector(t, admin);
    const [p1, p2] = [
      await crearPuesto(t, admin, { sectorId: sector.id }),
      await crearPuesto(t, admin, { sectorId: sector.id }),
    ];
    for (const puesto of [p1, p2]) {
      await request(t.http)
        .put(`${API}/stalls/${puesto.id}/merchant`)
        .set(admin.auth)
        .send({ merchantId: comerciante.usuario.id })
        .expect(200);
    }

    const rechazo = await request(t.http)
      .put(`${API}/users/${comerciante.usuario.id}/role`)
      .set(admin.auth)
      .send({ role: 'REPARTIDOR' })
      .expect(409);
    expect(rechazo.body).toMatchObject({
      statusCode: 409,
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'COMERCIANTE_CON_PUESTOS' },
    });
    expect(rechazo.body.message).toMatch(/puestos/);

    const [usuario] = await t.sql`select role from users where id = ${comerciante.usuario.id}`;
    expect(usuario).toEqual({ role: 'COMERCIANTE' });
    const [sesion] = await t.sql`
      select revoked_at from auth_sessions where id = ${comerciante.sesionId}`;
    expect(sesion).toEqual({ revoked_at: null });
    await request(t.http).get(`${API}/me`).set(comerciante.auth).expect(200);
    expect(
      await t.sql`select 1 from audit_log where action = 'ROL_CAMBIADO'
                  and entity_id = ${comerciante.usuario.id}`,
    ).toHaveLength(0);

    // Con un puesto todavía asociado sigue rechazándose; sin puestos, el cambio funciona.
    await request(t.http)
      .put(`${API}/stalls/${p1.id}/merchant`)
      .set(admin.auth)
      .send({ merchantId: null, reason: 'Deja este puesto' })
      .expect(200);
    await request(t.http)
      .put(`${API}/users/${comerciante.usuario.id}/role`)
      .set(admin.auth)
      .send({ role: 'REPARTIDOR' })
      .expect(409);
    await request(t.http)
      .put(`${API}/stalls/${p2.id}/merchant`)
      .set(admin.auth)
      .send({ merchantId: null, reason: 'Deja el mercado' })
      .expect(200);
    const cambio = await request(t.http)
      .put(`${API}/users/${comerciante.usuario.id}/role`)
      .set(admin.auth)
      .send({ role: 'REPARTIDOR' })
      .expect(200);
    expect(cambio.body.role).toBe('REPARTIDOR');
  });

  it('FR-016 un comerciante sin puestos y los demás roles cambian de rol como en la 001', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    await request(t.http)
      .put(`${API}/users/${comerciante.usuario.id}/role`)
      .set(admin.auth)
      .send({ role: 'ADMIN' })
      .expect(200);
    const repartidor = await sesionDe(t, 'REPARTIDOR');
    await request(t.http)
      .put(`${API}/users/${repartidor.usuario.id}/role`)
      .set(admin.auth)
      .send({ role: 'COMERCIANTE' })
      .expect(200);
  });
});
