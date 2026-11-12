import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  AUDIT_RECORDER,
  type DatosEntradaAuditoria,
} from '../src/modules/audit/application/audit-recorder.port.js';
import { AuditLogRepository } from '../src/modules/audit/infrastructure/audit-log.repository.js';
import { crearUsuario, sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import {
  API,
  asociarDirecto,
  auditoriaDe,
  crearPuesto,
  crearSector,
  estadoEnBd,
} from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Historia 1, escenarios 3 a 7 (FR-003 a FR-010, FR-018, FR-029, FR-030).

const DIAS = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO'];
const MOTIVO = 'Reclamo grave de un cliente';

describe('puestos, estado y plano digital (H1)', () => {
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

  /** Puesto con comerciante asociado (escrito en la BD; la asociación por API es de la fase 4). */
  async function puestoConComerciante(
    datos: { estado?: 'ACTIVO' | 'INACTIVO'; abierta?: boolean } = {},
  ) {
    const sector = await crearSector(t, admin);
    const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
    const comerciante = await crearUsuario(t, { rol: 'COMERCIANTE' });
    await asociarDirecto(t, {
      puestoId: puesto.id,
      comercianteId: comerciante.id,
      adminId: admin.usuario.id,
      ...datos,
    });
    return { sector, puesto, comerciante };
  }

  it('FR-003 FR-005 FR-018 el alta crea el puesto INACTIVO sin comerciante, con el código en mayúsculas y su tienda "Puesto <código>" cerrada y con los 7 días cerrados', async () => {
    const sector = await crearSector(t, admin, 'Carnes');
    const res = await request(t.http)
      .post(`${API}/stalls`)
      .set(admin.auth)
      .send({ code: ' c-01 ', sectorId: sector.id, number: '12' })
      .expect(201);
    expect(res.body).toMatchObject({
      id: expect.any(String),
      code: 'C-01',
      sectorId: sector.id,
      sectorName: 'Carnes',
      number: '12',
      status: 'INACTIVO',
      merchant: null,
      storeName: 'Puesto C-01',
      isOpenEffective: false,
      closedReason: 'SIN_COMERCIANTE',
      store: {
        name: 'Puesto C-01',
        description: null,
        isOpen: false,
        isOpenEffective: false,
        imageUrl: null,
        hours: DIAS.map((day) => ({ day, closed: true })),
      },
    });
    const [registro] = await auditoriaDe(t, 'PUESTO_CREADO', res.body.id);
    expect(registro).toMatchObject({
      actor_id: admin.usuario.id,
      entity_type: 'PUESTO',
      details: { codigo: 'C-01', sectorId: sector.id, numero: '12' },
    });
  });

  it('FR-003 un código repetido sin distinguir mayúsculas responde 409 CODIGO_EN_USO', async () => {
    const sector = await crearSector(t, admin);
    await crearPuesto(t, admin, { sectorId: sector.id, code: 'D-07' });
    const res = await request(t.http)
      .post(`${API}/stalls`)
      .set(admin.auth)
      .send({ code: 'd-07', sectorId: sector.id, number: '99' })
      .expect(409);
    expect(res.body.code).toBe('CODIGO_EN_USO');
  });

  it('FR-003 FR-004 el número es único dentro del sector, también al mover el puesto; en otro sector se permite', async () => {
    const carnes = await crearSector(t, admin);
    const verduras = await crearSector(t, admin);
    await crearPuesto(t, admin, { sectorId: carnes.id, number: '12' });
    const repetido = await request(t.http)
      .post(`${API}/stalls`)
      .set(admin.auth)
      .send({ code: `N-${randomUUID().slice(0, 4)}`, sectorId: carnes.id, number: '12' })
      .expect(409);
    expect(repetido.body.code).toBe('NUMERO_EN_USO');

    const otro = await crearPuesto(t, admin, { sectorId: verduras.id, number: '12' });
    const mover = await request(t.http)
      .patch(`${API}/stalls/${otro.id}`)
      .set(admin.auth)
      .send({ sectorId: carnes.id })
      .expect(409);
    expect(mover.body.code).toBe('NUMERO_EN_USO');

    const movido = await request(t.http)
      .patch(`${API}/stalls/${otro.id}`)
      .set(admin.auth)
      .send({ sectorId: carnes.id, number: '13' })
      .expect(200);
    expect(movido.body).toMatchObject({ sectorId: carnes.id, number: '13', code: otro.code });
    const [registro] = await auditoriaDe(t, 'PUESTO_EDITADO', otro.id);
    expect(registro?.details).toEqual({
      cambios: {
        sectorId: { antes: verduras.id, despues: carnes.id },
        number: { antes: '12', despues: '13' },
      },
    });
  });

  it('FR-004 el código no se puede cambiar: PATCH con code responde 400', async () => {
    const sector = await crearSector(t, admin);
    const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
    const res = await request(t.http)
      .patch(`${API}/stalls/${puesto.id}`)
      .set(admin.auth)
      .send({ code: 'OTRO-1' })
      .expect(400);
    expect(res.body.code).toBe('VALIDACION');
  });

  it('FR-003 un sector inexistente responde 404 y un puesto inexistente también', async () => {
    await request(t.http)
      .post(`${API}/stalls`)
      .set(admin.auth)
      .send({ code: 'X-01', sectorId: randomUUID(), number: '1' })
      .expect(404);
    const res = await request(t.http)
      .get(`${API}/stalls/${randomUUID()}`)
      .set(admin.auth)
      .expect(404);
    expect(res.body.code).toBe('NO_ENCONTRADO');
  });

  it('FR-006 pasar a ACTIVO un puesto sin comerciante responde 409 PUESTO_SIN_COMERCIANTE', async () => {
    const sector = await crearSector(t, admin);
    const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
    const res = await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'ACTIVO' })
      .expect(409);
    expect(res.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'PUESTO_SIN_COMERCIANTE' },
    });
    expect((await estadoEnBd(t, puesto.id))?.status).toBe('INACTIVO');
  });

  it('FR-006 el mismo estado responde 409 TRANSICION_INVALIDA', async () => {
    const sector = await crearSector(t, admin);
    const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
    const res = await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'INACTIVO' })
      .expect(409);
    expect(res.body.code).toBe('TRANSICION_INVALIDA');
  });

  it('FR-006 FR-029 suspender sin motivo se rechaza; con motivo queda SUSPENDIDO con historial y auditoría', async () => {
    const { puesto } = await puestoConComerciante({ estado: 'ACTIVO' });
    const sinMotivo = await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDIDO' })
      .expect(409);
    expect(sinMotivo.body.code).toBe('TRANSICION_INVALIDA');

    const res = await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDIDO', reason: MOTIVO })
      .expect(200);
    expect(res.body).toMatchObject({ status: 'SUSPENDIDO', closedReason: 'PUESTO_SUSPENDIDO' });

    const historial = await t.sql`
      select from_status, to_status, reason, cause, admin_id from stall_status_log
      where stall_id = ${puesto.id}`;
    expect(historial).toEqual([
      {
        from_status: 'ACTIVO',
        to_status: 'SUSPENDIDO',
        reason: MOTIVO,
        cause: 'ADMIN',
        admin_id: admin.usuario.id,
      },
    ]);
    const [registro] = await auditoriaDe(t, 'PUESTO_ESTADO_CAMBIADO', puesto.id);
    expect(registro?.details).toEqual({
      estadoAnterior: 'ACTIVO',
      estadoNuevo: 'SUSPENDIDO',
      motivo: MOTIVO,
      causa: 'ADMIN',
    });
  });

  it('FR-007 pasar a INACTIVO o SUSPENDIDO un puesto con la tienda abierta la cierra en la misma operación y audita TIENDA_CERRADA', async () => {
    const uno = await puestoConComerciante({ estado: 'ACTIVO', abierta: true });
    const dos = await puestoConComerciante({ estado: 'ACTIVO', abierta: true });

    await request(t.http)
      .put(`${API}/stalls/${uno.puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'INACTIVO' })
      .expect(200);
    await request(t.http)
      .put(`${API}/stalls/${dos.puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDIDO', reason: MOTIVO })
      .expect(200);

    expect(await estadoEnBd(t, uno.puesto.id)).toMatchObject({
      status: 'INACTIVO',
      is_open: false,
    });
    expect(await estadoEnBd(t, dos.puesto.id)).toMatchObject({
      status: 'SUSPENDIDO',
      is_open: false,
    });
    expect((await auditoriaDe(t, 'TIENDA_CERRADA', uno.puesto.id))[0]?.details).toEqual({
      causa: 'PUESTO_INACTIVO',
    });
    expect((await auditoriaDe(t, 'TIENDA_CERRADA', dos.puesto.id))[0]?.details).toEqual({
      causa: 'PUESTO_SUSPENDIDO',
    });
  });

  it('FR-006 un puesto con comerciante pasa a ACTIVO y de SUSPENDIDO vuelve con motivo', async () => {
    const { puesto } = await puestoConComerciante();
    await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'ACTIVO' })
      .expect(200);
    await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDIDO', reason: MOTIVO })
      .expect(200);
    await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'ACTIVO' })
      .expect(409);
    const res = await request(t.http)
      .put(`${API}/stalls/${puesto.id}/status`)
      .set(admin.auth)
      .send({ status: 'ACTIVO', reason: 'Reclamo aclarado con el cliente' })
      .expect(200);
    // Volver a ACTIVO no abre la tienda: la abre el comerciante.
    expect(res.body).toMatchObject({ status: 'ACTIVO', store: { isOpen: false } });
  });

  it('FR-009 el plano agrupa por sector (por nombre) y ordena por número, con comerciante o "sin comerciante", y se filtra por sector y estado', async () => {
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
    const verduras = await crearSector(t, admin, 'Verduras');
    const carnes = await crearSector(t, admin, 'Carnes');
    const c2 = await crearPuesto(t, admin, { sectorId: carnes.id, code: 'C-02', number: '2' });
    const c1 = await crearPuesto(t, admin, { sectorId: carnes.id, code: 'C-01', number: '1' });
    const v1 = await crearPuesto(t, admin, { sectorId: verduras.id, code: 'V-01', number: '1' });
    const comerciante = await crearUsuario(t, { rol: 'COMERCIANTE' });
    await asociarDirecto(t, {
      puestoId: c2.id,
      comercianteId: comerciante.id,
      adminId: admin.usuario.id,
      estado: 'ACTIVO',
    });

    const { body } = await request(t.http).get(`${API}/stalls`).set(admin.auth).expect(200);
    expect(body.map((s: { name: string }) => s.name)).toEqual(['Carnes', 'Verduras']);
    expect(body[0].stalls.map((p: { code: string }) => p.code)).toEqual(['C-01', 'C-02']);
    expect(body[0].stalls[0]).toMatchObject({ id: c1.id, merchant: null, status: 'INACTIVO' });
    expect(body[0].stalls[1]).toMatchObject({
      id: c2.id,
      status: 'ACTIVO',
      merchant: {
        id: comerciante.id,
        name: comerciante.nombre,
        email: comerciante.email,
        status: 'ACTIVA',
      },
      isOpenEffective: false,
      closedReason: 'MARCADA_CERRADA',
    });
    expect(body[1].stalls.map((p: { id: string }) => p.id)).toEqual([v1.id]);

    const porSector = await request(t.http)
      .get(`${API}/stalls?sectorId=${verduras.id}`)
      .set(admin.auth)
      .expect(200);
    expect(porSector.body.map((s: { id: string }) => s.id)).toEqual([verduras.id]);

    const activos = await request(t.http)
      .get(`${API}/stalls?status=ACTIVO`)
      .set(admin.auth)
      .expect(200);
    expect(activos.body).toHaveLength(1);
    expect(activos.body[0].stalls.map((p: { id: string }) => p.id)).toEqual([c2.id]);

    await request(t.http).get(`${API}/stalls?status=CERRADO`).set(admin.auth).expect(400);
  });

  it('FR-010 un sector sin puestos aparece en el plano con la lista vacía (salvo con filtro de estado)', async () => {
    const vacio = await crearSector(t, admin, 'Sin puestos aún');
    const { body } = await request(t.http).get(`${API}/stalls`).set(admin.auth).expect(200);
    expect(body).toContainEqual({ id: vacio.id, name: 'Sin puestos aún', stalls: [] });
  });
});

describe('FR-030 auditoría dentro de la transacción del cambio de estado', () => {
  it('FR-030 si la auditoría de PUESTO_ESTADO_CAMBIADO falla, el estado, el historial y la tienda no cambian', async () => {
    const t = await crearAppPrueba({
      ajustar: (builder) =>
        builder.overrideProvider(AUDIT_RECORDER).useFactory({
          inject: [AuditLogRepository],
          factory: (real: AuditLogRepository) => ({
            registrar: (datos: DatosEntradaAuditoria, tx?: never) =>
              datos.accion === 'PUESTO_ESTADO_CAMBIADO'
                ? Promise.reject(new Error('fallo simulado de la auditoría'))
                : real.registrar(datos, tx),
          }),
        }),
    });
    try {
      await t.limpiar();
      const admin = await sesionDe(t, 'ADMIN');
      const sector = await crearSector(t, admin);
      const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
      const comerciante = await crearUsuario(t, { rol: 'COMERCIANTE' });
      await asociarDirecto(t, {
        puestoId: puesto.id,
        comercianteId: comerciante.id,
        adminId: admin.usuario.id,
        estado: 'ACTIVO',
        abierta: true,
      });

      const res = await request(t.http)
        .put(`${API}/stalls/${puesto.id}/status`)
        .set(admin.auth)
        .send({ status: 'SUSPENDIDO', reason: MOTIVO })
        .expect(500);
      expect(res.body.code).toBe('ERROR_INTERNO');

      expect(await estadoEnBd(t, puesto.id)).toMatchObject({ status: 'ACTIVO', is_open: true });
      expect(
        await t.sql`select 1 from stall_status_log where stall_id = ${puesto.id}`,
      ).toHaveLength(0);
      expect(await auditoriaDe(t, 'TIENDA_CERRADA', puesto.id)).toHaveLength(0);
    } finally {
      await t.cerrar();
    }
  });
});
