import request from 'supertest';
import { crearUsuario, sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { HORARIO_CERRADO } from './permisos/matriz.js';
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

  /** Puesto ACTIVO del comerciante, por la API, con la tienda cerrada. */
  async function puestoActivoDe(comerciante: SesionDePrueba, sectorId: string) {
    const puesto = await crearPuesto(t, admin, { sectorId });
    await request(t.http)
      .put(`${API}/stalls/${puesto.id}/merchant`)
      .set(admin.auth)
      .send({ merchantId: comerciante.usuario.id })
      .expect(200);
    await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'ACTIVO' })
      .expect(200);
    return puesto;
  }

  async function estadoFinal(puestoId: string) {
    const [fila] = await t.sql<{ status: string; merchant_id: string | null; is_open: boolean }[]>`
      select p.status, p.merchant_id, s.is_open from stalls p join stores s on s.stall_id = p.id
      where p.id = ${puestoId}`;
    return fila!;
  }

  const CARRERAS = [
    {
      nombre: 'pasar el puesto a SUSPENDIDO',
      cuerpo: { status: 'SUSPENDIDO', reason: 'Reclamo grave de un cliente' },
      ruta: 'status',
    },
    { nombre: 'pasar el puesto a INACTIVO', cuerpo: { status: 'INACTIVO' }, ruta: 'status' },
    {
      nombre: 'quitar el comerciante',
      cuerpo: { merchantId: null, reason: 'Deja el mercado' },
      ruta: 'merchant',
    },
  ] as const;

  it.each(CARRERAS)(
    `SC-006 FR-022 abrir la tienda a la vez que el admin decide $nombre nunca deja una tienda abierta en un puesto no ACTIVO o sin comerciante (${REPETICIONES} repeticiones)`,
    async (carrera) => {
      const sector = await crearSector(t, admin);
      for (let i = 0; i < REPETICIONES; i++) {
        const comerciante = await sesionDe(t, 'COMERCIANTE');
        const puesto = await puestoActivoDe(comerciante, sector.id);

        const [apertura, admin_] = await Promise.all([
          request(t.http)
            .put(`${API}/me/stalls/${puesto.id}/store/open`)
            .set(comerciante.auth)
            .send({ isOpen: true }),
          request(t.http)
            .put(`${API}/stalls/${puesto.id}/${carrera.ruta}`)
            .set(admin.auth)
            .send(carrera.cuerpo),
        ]);

        // El admin siempre gana su operación; la apertura se aplica antes (y se cierra) o se rechaza
        // después: 409 por el estado, o 403 si el puesto ya no es suyo.
        expect(admin_.status, `repetición ${i}`).toBe(200);
        expect([200, 403, 409], `repetición ${i}`).toContain(apertura.status);
        const final = await estadoFinal(puesto.id);
        const invalida = final.is_open && (final.status !== 'ACTIVO' || final.merchant_id === null);
        expect(invalida, `repetición ${i}: ${JSON.stringify(final)}`).toBe(false);
        expect(final.is_open, `repetición ${i}`).toBe(false);
      }
    },
  );

  it(`RB-01 FR-023 editar la tienda a la vez que el admin reasigna el puesto: la edición se aplica antes o responde 403, nunca después (${REPETICIONES} repeticiones)`, async () => {
    const sector = await crearSector(t, admin);
    for (let i = 0; i < REPETICIONES; i++) {
      const anterior = await sesionDe(t, 'COMERCIANTE');
      const nuevo = await crearUsuario(t, { rol: 'COMERCIANTE' });
      const puesto = await puestoActivoDe(anterior, sector.id);
      const nombre = `Edición ${i} del anterior`;

      const [edicion, reasignacion] = await Promise.all([
        request(t.http)
          .put(`${API}/me/stalls/${puesto.id}/store`)
          .set(anterior.auth)
          .send({ name: nombre, description: null, hours: HORARIO_CERRADO }),
        request(t.http)
          .put(`${API}/stalls/${puesto.id}/merchant`)
          .set(admin.auth)
          .send({ merchantId: nuevo.id, reason: 'Traspaso del puesto' }),
      ]);

      expect(reasignacion.status, `repetición ${i}`).toBe(200);
      expect([200, 403], `repetición ${i}`).toContain(edicion.status);
      const [tienda] = await t.sql<{ name: string; updated_by: string | null }[]>`
        select name, updated_by from stores where stall_id = ${puesto.id}`;
      if (edicion.status === 200) {
        // Aplicada antes de la reasignación: el nombre es el del anterior y la escribió él.
        expect(tienda, `repetición ${i}`).toMatchObject({
          name: nombre,
          updated_by: anterior.usuario.id,
        });
        const [registro] = await t.sql`
          select id from audit_log where action = 'TIENDA_EDITADA' and entity_id = ${puesto.id}`;
        const [reasignado] = await t.sql`
          select id from audit_log where action = 'COMERCIANTE_REASIGNADO' and entity_id = ${puesto.id}`;
        expect(Number(registro!.id), `repetición ${i}`).toBeLessThan(Number(reasignado!.id));
      } else {
        // Rechazada después: el anterior ya no escribió nada en la tienda.
        expect(tienda!.name, `repetición ${i}`).not.toBe(nombre);
      }
    }
  });
});
