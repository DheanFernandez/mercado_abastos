import { randomUUID } from 'node:crypto';
import type { EstadoCuenta, Rol } from '@mercado/shared';
import request from 'supertest';
import { DATABASE, type Database } from '../src/database/database.module.js';
import { TIENDAS_REPOSITORY } from '../src/modules/market/application/ports/tiendas.repository.js';
import { DrizzleTiendasRepository } from '../src/modules/market/infrastructure/drizzle-tiendas.repository.js';
import { crearUsuario, sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, auditoriaDe, crearPuesto, crearSector, estadoEnBd } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Historia 2, escenarios 1 a 4 y 6 (FR-011 a FR-015, FR-017, FR-029).

const MOTIVO = 'Traspaso del puesto a otro familiar';

describe('asociación de comerciantes a puestos (H2)', () => {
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

  async function nuevoPuesto() {
    const sector = await crearSector(t, admin);
    return crearPuesto(t, admin, { sectorId: sector.id });
  }

  const asignar = (puestoId: string, cuerpo: Record<string, unknown>) =>
    request(t.http).put(`${API}/stalls/${puestoId}/merchant`).set(admin.auth).send(cuerpo);

  const estado = (puestoId: string, status: string, reason?: string) =>
    request(t.http)
      .put(`${API}/stalls/${puestoId}/status`)
      .set(admin.auth)
      .send({ status, ...(reason && { reason }) })
      .expect(200);

  const abrirEnBd = (puestoId: string) =>
    t.sql`update stores set is_open = true where stall_id = ${puestoId}`;

  const vigentes = (puestoId: string) =>
    t.sql<{ merchant_id: string }[]>`
      select merchant_id from stall_assignments where stall_id = ${puestoId} and ended_at is null`;

  it.each(['ACTIVA', 'PENDIENTE_ACTIVACION'] as EstadoCuenta[])(
    'FR-012 FR-029 el admin asocia un comerciante con la cuenta %s; el puesto lo muestra y se audita COMERCIANTE_ASOCIADO',
    async (estadoCuenta) => {
      const puesto = await nuevoPuesto();
      const comerciante = await crearUsuario(t, { rol: 'COMERCIANTE', estado: estadoCuenta });

      const res = await asignar(puesto.id, { merchantId: comerciante.id }).expect(200);

      expect(res.body.merchant).toEqual({
        id: comerciante.id,
        name: comerciante.nombre,
        email: comerciante.email,
        status: estadoCuenta,
      });
      expect(await vigentes(puesto.id)).toEqual([{ merchant_id: comerciante.id }]);
      const [registro] = await auditoriaDe(t, 'COMERCIANTE_ASOCIADO', puesto.id);
      expect(registro).toMatchObject({
        actor_id: admin.usuario.id,
        entity_type: 'PUESTO',
        details: { comercianteId: comerciante.id },
      });
    },
  );

  it.each(['CLIENTE', 'REPARTIDOR', 'ADMIN'] as Rol[])(
    'FR-012 asociar un usuario con rol %s responde 409 USUARIO_NO_COMERCIANTE y no cambia nada',
    async (rol) => {
      const puesto = await nuevoPuesto();
      const usuario = await crearUsuario(t, { rol });
      const res = await asignar(puesto.id, { merchantId: usuario.id }).expect(409);
      expect(res.body).toMatchObject({
        code: 'OPERACION_NO_PERMITIDA',
        details: { regla: 'USUARIO_NO_COMERCIANTE' },
      });
      expect((await estadoEnBd(t, puesto.id))?.merchant_id).toBeNull();
      expect(await vigentes(puesto.id)).toEqual([]);
      expect(await auditoriaDe(t, 'COMERCIANTE_ASOCIADO', puesto.id)).toEqual([]);
    },
  );

  it('FR-012 asociar un comerciante suspendido responde 409 COMERCIANTE_SUSPENDIDO y no cambia nada', async () => {
    const puesto = await nuevoPuesto();
    const suspendido = await crearUsuario(t, { rol: 'COMERCIANTE', estado: 'SUSPENDIDA' });
    const res = await asignar(puesto.id, { merchantId: suspendido.id }).expect(409);
    expect(res.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'COMERCIANTE_SUSPENDIDO' },
    });
    expect((await estadoEnBd(t, puesto.id))?.merchant_id).toBeNull();
  });

  it('FR-012 un merchantId inexistente responde 404 y un puesto inexistente también', async () => {
    const puesto = await nuevoPuesto();
    await asignar(puesto.id, { merchantId: randomUUID() }).expect(404);
    const comerciante = await crearUsuario(t, { rol: 'COMERCIANTE' });
    await asignar(randomUUID(), { merchantId: comerciante.id }).expect(404);
  });

  it('FR-012 asociar al mismo comerciante responde 409 MISMO_COMERCIANTE', async () => {
    const puesto = await nuevoPuesto();
    const comerciante = await crearUsuario(t, { rol: 'COMERCIANTE' });
    await asignar(puesto.id, { merchantId: comerciante.id }).expect(200);
    const res = await asignar(puesto.id, { merchantId: comerciante.id, reason: MOTIVO }).expect(
      409,
    );
    expect(res.body.details).toEqual({ regla: 'MISMO_COMERCIANTE' });
  });

  it('FR-015 asociar sin motivo un puesto que ya tiene comerciante responde 409 PUESTO_CON_COMERCIANTE', async () => {
    const puesto = await nuevoPuesto();
    const [a, b] = [
      await crearUsuario(t, { rol: 'COMERCIANTE' }),
      await crearUsuario(t, { rol: 'COMERCIANTE' }),
    ];
    await asignar(puesto.id, { merchantId: a.id }).expect(200);
    const res = await asignar(puesto.id, { merchantId: b.id }).expect(409);
    expect(res.body.details).toEqual({ regla: 'PUESTO_CON_COMERCIANTE' });
    expect(await vigentes(puesto.id)).toEqual([{ merchant_id: a.id }]);
  });

  it('FR-014 FR-029 reasignar con motivo cambia el comerciante, cierra la tienda abierta en la misma operación y conserva el estado del puesto', async () => {
    const puesto = await nuevoPuesto();
    const [a, b] = [
      await crearUsuario(t, { rol: 'COMERCIANTE' }),
      await crearUsuario(t, { rol: 'COMERCIANTE' }),
    ];
    await asignar(puesto.id, { merchantId: a.id }).expect(200);
    await estado(puesto.id, 'ACTIVO');
    await abrirEnBd(puesto.id);

    const res = await asignar(puesto.id, { merchantId: b.id, reason: MOTIVO }).expect(200);

    expect(res.body).toMatchObject({
      status: 'ACTIVO',
      merchant: { id: b.id },
      store: { isOpen: false },
    });
    expect(await estadoEnBd(t, puesto.id)).toEqual({
      status: 'ACTIVO',
      merchant_id: b.id,
      is_open: false,
    });
    expect(await vigentes(puesto.id)).toEqual([{ merchant_id: b.id }]);
    expect((await auditoriaDe(t, 'COMERCIANTE_REASIGNADO', puesto.id))[0]?.details).toEqual({
      comercianteAnteriorId: a.id,
      comercianteNuevoId: b.id,
      motivo: MOTIVO,
    });
    expect((await auditoriaDe(t, 'TIENDA_CERRADA', puesto.id))[0]?.details).toEqual({
      causa: 'REASIGNACION',
    });
    expect(await auditoriaDe(t, 'PUESTO_ESTADO_CAMBIADO', puesto.id)).toHaveLength(1); // solo → ACTIVO

    // El plano muestra al nuevo comerciante.
    const plano = await request(t.http).get(`${API}/stalls`).set(admin.auth).expect(200);
    const enPlano = plano.body
      .flatMap((s: { stalls: { id: string }[] }) => s.stalls)
      .find((p: { id: string }) => p.id === puesto.id);
    expect(enPlano.merchant.id).toBe(b.id);
  });

  it('FR-014 reasignar sin motivo no es una reasignación: responde 409 PUESTO_CON_COMERCIANTE', async () => {
    const puesto = await nuevoPuesto();
    const [a, b] = [
      await crearUsuario(t, { rol: 'COMERCIANTE' }),
      await crearUsuario(t, { rol: 'COMERCIANTE' }),
    ];
    await asignar(puesto.id, { merchantId: a.id }).expect(200);
    await asignar(puesto.id, { merchantId: b.id }).expect(409);
    expect((await estadoEnBd(t, puesto.id))?.merchant_id).toBe(a.id);
  });

  it('FR-014 FR-029 quitar el comerciante de un puesto ACTIVO lo deja INACTIVO, sin comerciante y con la tienda cerrada, en una sola operación auditada', async () => {
    const puesto = await nuevoPuesto();
    const a = await crearUsuario(t, { rol: 'COMERCIANTE' });
    await asignar(puesto.id, { merchantId: a.id }).expect(200);
    await estado(puesto.id, 'ACTIVO');
    await abrirEnBd(puesto.id);

    const res = await asignar(puesto.id, { merchantId: null, reason: 'Dejó el mercado' }).expect(
      200,
    );

    expect(res.body).toMatchObject({
      status: 'INACTIVO',
      merchant: null,
      closedReason: 'SIN_COMERCIANTE',
    });
    expect(await estadoEnBd(t, puesto.id)).toEqual({
      status: 'INACTIVO',
      merchant_id: null,
      is_open: false,
    });
    expect(await vigentes(puesto.id)).toEqual([]);
    expect((await auditoriaDe(t, 'COMERCIANTE_DESASOCIADO', puesto.id))[0]?.details).toEqual({
      comercianteAnteriorId: a.id,
      motivo: 'Dejó el mercado',
    });
    const cambios = await auditoriaDe(t, 'PUESTO_ESTADO_CAMBIADO', puesto.id);
    expect(cambios.at(-1)?.details).toEqual({
      estadoAnterior: 'ACTIVO',
      estadoNuevo: 'INACTIVO',
      motivo: 'Dejó el mercado',
      causa: 'DESASOCIACION',
    });
    expect((await auditoriaDe(t, 'TIENDA_CERRADA', puesto.id))[0]?.details).toEqual({
      causa: 'DESASOCIACION',
    });
    const [log] = await t.sql`
      select from_status, to_status, cause from stall_status_log
      where stall_id = ${puesto.id} order by id desc limit 1`;
    expect(log).toEqual({ from_status: 'ACTIVO', to_status: 'INACTIVO', cause: 'DESASOCIACION' });
  });

  it('FR-014 quitar el comerciante de un puesto SUSPENDIDO lo deja SUSPENDIDO y sin comerciante', async () => {
    const puesto = await nuevoPuesto();
    const a = await crearUsuario(t, { rol: 'COMERCIANTE' });
    await asignar(puesto.id, { merchantId: a.id }).expect(200);
    await estado(puesto.id, 'SUSPENDIDO', 'Reclamo grave de un cliente');
    await asignar(puesto.id, { merchantId: null, reason: 'Dejó el mercado' }).expect(200);
    expect(await estadoEnBd(t, puesto.id)).toMatchObject({
      status: 'SUSPENDIDO',
      merchant_id: null,
    });
  });

  it('FR-014 quitar exige motivo (400 en reason) y en un puesto sin comerciante responde 409 PUESTO_SIN_COMERCIANTE', async () => {
    const puesto = await nuevoPuesto();
    const sinComerciante = await asignar(puesto.id, { merchantId: null, reason: MOTIVO }).expect(
      409,
    );
    expect(sinComerciante.body.details).toEqual({ regla: 'PUESTO_SIN_COMERCIANTE' });

    const a = await crearUsuario(t, { rol: 'COMERCIANTE' });
    await asignar(puesto.id, { merchantId: a.id }).expect(200);
    const sinMotivo = await asignar(puesto.id, { merchantId: null }).expect(400);
    expect(sinMotivo.body).toMatchObject({
      code: 'VALIDACION',
      details: { campos: [expect.objectContaining({ campo: 'reason' })] },
    });
    expect((await estadoEnBd(t, puesto.id))?.merchant_id).toBe(a.id);
  });

  it('FR-017 el historial lista todas las asociaciones del puesto, la más reciente primero, con admin y motivos', async () => {
    const puesto = await nuevoPuesto();
    const [a, b] = [
      await crearUsuario(t, { rol: 'COMERCIANTE' }),
      await crearUsuario(t, { rol: 'COMERCIANTE' }),
    ];
    await asignar(puesto.id, { merchantId: a.id }).expect(200);
    await asignar(puesto.id, { merchantId: b.id, reason: MOTIVO }).expect(200);
    await asignar(puesto.id, { merchantId: null, reason: 'Dejó el mercado' }).expect(200);

    const res = await request(t.http)
      .get(`${API}/stalls/${puesto.id}/assignments`)
      .set(admin.auth)
      .expect(200);

    expect(res.body).toEqual([
      {
        merchant: { id: b.id, name: b.nombre, email: b.email, status: 'ACTIVA' },
        startedAt: expect.any(String),
        assignedBy: admin.usuario.id,
        startReason: MOTIVO,
        endedAt: expect.any(String),
        endedBy: admin.usuario.id,
        endReason: 'Dejó el mercado',
      },
      {
        merchant: { id: a.id, name: a.nombre, email: a.email, status: 'ACTIVA' },
        startedAt: expect.any(String),
        assignedBy: admin.usuario.id,
        startReason: null,
        endedAt: expect.any(String),
        endedBy: admin.usuario.id,
        endReason: MOTIVO,
      },
    ]);
    await request(t.http)
      .get(`${API}/stalls/${randomUUID()}/assignments`)
      .set(admin.auth)
      .expect(404);
  });
});

describe('FR-014 la reasignación y la desasociación se aplican enteras o no se aplican', () => {
  it('FR-014 si cerrar la tienda falla, ni la reasignación ni la desasociación cambian nada', async () => {
    const t = await crearAppPrueba({
      ajustar: (builder) =>
        builder.overrideProvider(TIENDAS_REPOSITORY).useFactory({
          inject: [DATABASE],
          factory: (db: Database) => {
            const real = new DrizzleTiendasRepository(db);
            return Object.assign(Object.create(real) as DrizzleTiendasRepository, {
              cerrar: () => Promise.reject(new Error('fallo simulado al cerrar la tienda')),
            });
          },
        }),
    });
    try {
      await t.limpiar();
      const admin = await sesionDe(t, 'ADMIN');
      const sector = await crearSector(t, admin);
      const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
      const [a, b] = [
        await crearUsuario(t, { rol: 'COMERCIANTE' }),
        await crearUsuario(t, { rol: 'COMERCIANTE' }),
      ];
      const asignar = (cuerpo: Record<string, unknown>) =>
        request(t.http).put(`${API}/stalls/${puesto.id}/merchant`).set(admin.auth).send(cuerpo);
      await asignar({ merchantId: a.id }).expect(200);
      await request(t.http)
        .put(`${API}/stalls/${puesto.id}/status`)
        .set(admin.auth)
        .send({ status: 'ACTIVO' })
        .expect(200);
      await t.sql`update stores set is_open = true where stall_id = ${puesto.id}`;

      await asignar({ merchantId: b.id, reason: MOTIVO }).expect(500);
      await asignar({ merchantId: null, reason: 'Dejó el mercado' }).expect(500);

      expect(await estadoEnBd(t, puesto.id)).toEqual({
        status: 'ACTIVO',
        merchant_id: a.id,
        is_open: true,
      });
      const asociaciones = await t.sql`
        select merchant_id, ended_at from stall_assignments where stall_id = ${puesto.id}`;
      expect(asociaciones).toEqual([{ merchant_id: a.id, ended_at: null }]);
      expect(await auditoriaDe(t, 'COMERCIANTE_REASIGNADO', puesto.id)).toEqual([]);
      expect(await auditoriaDe(t, 'COMERCIANTE_DESASOCIADO', puesto.id)).toEqual([]);
    } finally {
      await t.cerrar();
    }
  });
});
