import request from 'supertest';
import { crearUsuario, sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, crearPuesto, crearSector } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Concurrencia de la spec 002 (research R5). Cada caso se repite REPETICIONES veces con peticiones
// lanzadas a la vez; la BD (bloqueos de fila e índice único parcial) decide el orden.

const REPETICIONES = 20;

describe('concurrencia del mercado', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let otroAdmin: SesionDePrueba;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    // Dos admins distintos, como en el escenario 7 de la historia 2.
    [admin, otroAdmin] = [await sesionDe(t, 'ADMIN'), await sesionDe(t, 'ADMIN')];
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it(`FR-015 dos admins asocian a la vez comerciantes distintos al mismo puesto: una 200 y otra 409 PUESTO_CON_COMERCIANTE, con una sola asociación vigente (${REPETICIONES} repeticiones)`, async () => {
    const sector = await crearSector(t, admin);
    for (let i = 0; i < REPETICIONES; i++) {
      const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
      const [a, b] = [
        await crearUsuario(t, { rol: 'COMERCIANTE' }),
        await crearUsuario(t, { rol: 'COMERCIANTE' }),
      ];

      const respuestas = await Promise.all([
        request(t.http)
          .put(`${API}/stalls/${puesto.id}/merchant`)
          .set(admin.auth)
          .send({ merchantId: a.id }),
        request(t.http)
          .put(`${API}/stalls/${puesto.id}/merchant`)
          .set(otroAdmin.auth)
          .send({ merchantId: b.id }),
      ]);

      const estados = respuestas.map((r) => r.status).sort((x, y) => x - y);
      expect(estados, `repetición ${i}`).toEqual([200, 409]);
      const perdedora = respuestas.find((r) => r.status === 409)!;
      expect(perdedora.body.details).toEqual({ regla: 'PUESTO_CON_COMERCIANTE' });
      const ganador = respuestas[0]!.status === 200 ? a.id : b.id;

      const vigentes = await t.sql`
        select merchant_id from stall_assignments where stall_id = ${puesto.id} and ended_at is null`;
      expect(vigentes, `repetición ${i}`).toEqual([{ merchant_id: ganador }]);
      const [fila] = await t.sql`select merchant_id from stalls where id = ${puesto.id}`;
      expect(fila, `repetición ${i}`).toEqual({ merchant_id: ganador });
    }
  });

  it(`FR-016 un cambio de rol y una asociación simultáneos del mismo comerciante nunca dejan a un no comerciante asociado (${REPETICIONES} repeticiones)`, async () => {
    const sector = await crearSector(t, admin);
    for (let i = 0; i < REPETICIONES; i++) {
      const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
      const comerciante = await crearUsuario(t, { rol: 'COMERCIANTE' });

      const [rol, asociacion] = await Promise.all([
        request(t.http)
          .put(`${API}/users/${comerciante.id}/role`)
          .set(admin.auth)
          .send({ role: 'REPARTIDOR' }),
        request(t.http)
          .put(`${API}/stalls/${puesto.id}/merchant`)
          .set(otroAdmin.auth)
          .send({ merchantId: comerciante.id }),
      ]);

      // Gana exactamente una de las dos, y la otra se rechaza por la regla que corresponde.
      expect(
        [rol.status, asociacion.status].sort((x, y) => x - y),
        `repetición ${i}`,
      ).toEqual([200, 409]);
      if (rol.status === 200) {
        expect(asociacion.body.details).toEqual({ regla: 'USUARIO_NO_COMERCIANTE' });
      } else {
        expect(rol.body.details).toEqual({ regla: 'COMERCIANTE_CON_PUESTOS' });
      }

      const [estado] = await t.sql<{ role: string; merchant_id: string | null }[]>`
        select u.role, p.merchant_id from users u, stalls p
        where u.id = ${comerciante.id} and p.id = ${puesto.id}`;
      const asociadoSinSerComerciante =
        estado!.merchant_id === comerciante.id && estado!.role !== 'COMERCIANTE';
      expect(asociadoSinSerComerciante, `repetición ${i}`).toBe(false);
    }
  });
});
