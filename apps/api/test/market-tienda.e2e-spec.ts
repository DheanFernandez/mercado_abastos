import request from 'supertest';
import { DATABASE, type Database } from '../src/database/database.module.js';
import { TIENDAS_REPOSITORY } from '../src/modules/market/application/ports/tiendas.repository.js';
import { DrizzleTiendasRepository } from '../src/modules/market/infrastructure/drizzle-tiendas.repository.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, auditoriaDe, crearPuesto, crearSector, estadoEnBd } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Historia 3, escenarios 1 a 7 (FR-019 a FR-023, FR-025, FR-029) y FR-007 desde el lado de la tienda.

const DIAS = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO'];
const CERRADO = DIAS.map((day) => ({ day, closed: true }));
const CON_LUNES = [
  { day: 'LUNES', closed: false, opensAt: '06:00', closesAt: '14:00' },
  ...CERRADO.slice(1),
];
const MOTIVO = 'Reclamo grave de un cliente';

describe('Mi puesto / Mi tienda (H3)', () => {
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

  /** Puesto asociado por la API al comerciante, en el estado pedido. */
  async function puestoDe(
    comerciante: SesionDePrueba,
    estado: 'ACTIVO' | 'INACTIVO' | 'SUSPENDIDO' = 'ACTIVO',
    datos: { sectorName?: string; number?: string } = {},
  ) {
    const sector = await crearSector(t, admin, datos.sectorName);
    const puesto = await crearPuesto(t, admin, { sectorId: sector.id, number: datos.number });
    await request(t.http)
      .put(`${API}/stalls/${puesto.id}/merchant`)
      .set(admin.auth)
      .send({ merchantId: comerciante.usuario.id })
      .expect(200);
    if (estado !== 'INACTIVO') {
      await request(t.http)
        .put(`${API}/stalls/${puesto.id}/status`)
        .set(admin.auth)
        .send({ status: estado, ...(estado === 'SUSPENDIDO' && { reason: MOTIVO }) })
        .expect(200);
    }
    return { sector, puesto };
  }

  const editar = (c: SesionDePrueba, puestoId: string, cuerpo: Record<string, unknown>) =>
    request(t.http).put(`${API}/me/stalls/${puestoId}/store`).set(c.auth).send(cuerpo);
  const abrir = (c: SesionDePrueba, puestoId: string, isOpen: boolean) =>
    request(t.http).put(`${API}/me/stalls/${puestoId}/store/open`).set(c.auth).send({ isOpen });

  it('FR-025 GET /me/stalls lista solo los puestos del comerciante, en el orden del plano; vacío si no tiene', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const otro = await sesionDe(t, 'COMERCIANTE');
    const uno = await puestoDe(comerciante, 'ACTIVO', { sectorName: 'Aaa carnes' });
    const dos = await puestoDe(comerciante, 'INACTIVO', { sectorName: 'Bbb verduras' });
    await puestoDe(otro);

    const res = await request(t.http).get(`${API}/me/stalls`).set(comerciante.auth).expect(200);
    expect(res.body.map((p: { id: string }) => p.id)).toEqual([uno.puesto.id, dos.puesto.id]);
    expect(res.body[0]).toEqual({
      id: uno.puesto.id,
      code: uno.puesto.code,
      sectorId: uno.sector.id,
      sectorName: 'Aaa carnes',
      number: uno.puesto.number,
      status: 'ACTIVO',
      storeName: `Puesto ${uno.puesto.code}`,
      isOpenEffective: false,
      closedReason: 'MARCADA_CERRADA',
    });
    // Sin comerciante ni datos de otros.
    expect(res.body[0]).not.toHaveProperty('merchant');

    const sinPuestos = await sesionDe(t, 'COMERCIANTE');
    const vacio = await request(t.http).get(`${API}/me/stalls`).set(sinPuestos.auth).expect(200);
    expect(vacio.body).toEqual([]);
  });

  it('FR-021 GET /me/stalls/{id} devuelve el puesto con su tienda y lo que el comerciante puede hacer', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const { puesto } = await puestoDe(comerciante, 'ACTIVO');
    const res = await request(t.http)
      .get(`${API}/me/stalls/${puesto.id}`)
      .set(comerciante.auth)
      .expect(200);
    expect(res.body).toMatchObject({
      id: puesto.id,
      status: 'ACTIVO',
      canEditStore: true,
      canOpenStore: true,
      store: { name: `Puesto ${puesto.code}`, hours: CERRADO, isOpen: false, imageUrl: null },
    });
    const tienda = await request(t.http)
      .get(`${API}/me/stalls/${puesto.id}/store`)
      .set(comerciante.auth)
      .expect(200);
    expect(tienda.body).toEqual(res.body.store);
  });

  it('FR-019 FR-023 FR-029 editar nombre, descripción y horario guarda los tres juntos y audita solo lo que cambió', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const { puesto } = await puestoDe(comerciante, 'ACTIVO');

    const res = await editar(comerciante, puesto.id, {
      name: '  Carnes Rosa ',
      description: 'Res, cerdo y pollo fresco',
      hours: CON_LUNES,
    }).expect(200);
    expect(res.body).toMatchObject({
      name: 'Carnes Rosa',
      description: 'Res, cerdo y pollo fresco',
      hours: CON_LUNES,
    });
    const [fila] = await t.sql`select name, description, hours, updated_by from stores
                               where stall_id = ${puesto.id}`;
    expect(fila).toEqual({
      name: 'Carnes Rosa',
      description: 'Res, cerdo y pollo fresco',
      hours: CON_LUNES,
      updated_by: comerciante.usuario.id,
    });
    const [registro] = await auditoriaDe(t, 'TIENDA_EDITADA', puesto.id);
    expect(registro).toMatchObject({
      actor_id: comerciante.usuario.id,
      details: {
        cambios: {
          name: { antes: `Puesto ${puesto.code}`, despues: 'Carnes Rosa' },
          description: { antes: null, despues: 'Res, cerdo y pollo fresco' },
          hours: { antes: CERRADO, despues: CON_LUNES },
        },
      },
    });

    // Solo cambia el nombre: solo el nombre en la auditoría. Sin cambios: sin auditoría.
    await editar(comerciante, puesto.id, {
      name: 'Carnes Rosa e hijos',
      description: 'Res, cerdo y pollo fresco',
      hours: CON_LUNES,
    }).expect(200);
    await editar(comerciante, puesto.id, {
      name: 'Carnes Rosa e hijos',
      description: 'Res, cerdo y pollo fresco',
      hours: CON_LUNES,
    }).expect(200);
    const registros = await auditoriaDe(t, 'TIENDA_EDITADA', puesto.id);
    expect(registros).toHaveLength(2);
    expect(registros[1]!.details).toEqual({
      cambios: { name: { antes: 'Carnes Rosa', despues: 'Carnes Rosa e hijos' } },
    });
  });

  it('FR-020 un horario con la apertura igual o posterior al cierre responde 400 con el día afectado', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const { puesto } = await puestoDe(comerciante, 'ACTIVO');
    const invertido = [
      { day: 'LUNES', closed: false, opensAt: '14:00', closesAt: '06:00' },
      ...CERRADO.slice(1),
    ];
    const res = await editar(comerciante, puesto.id, {
      name: 'Carnes Rosa',
      description: null,
      hours: invertido,
    }).expect(400);
    expect(res.body).toMatchObject({
      code: 'VALIDACION',
      details: {
        campos: [{ campo: 'hours.0', mensaje: expect.stringContaining('lunes') }],
      },
    });
    const [fila] = await t.sql`select name from stores where stall_id = ${puesto.id}`;
    expect(fila).toEqual({ name: `Puesto ${puesto.code}` });
  });

  it('FR-021 FR-029 en un puesto ACTIVO abre y cierra la tienda con TIENDA_ABIERTA y TIENDA_CERRADA; pedir el estado que ya tiene no audita', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const { puesto } = await puestoDe(comerciante, 'ACTIVO');

    const abierta = await abrir(comerciante, puesto.id, true).expect(200);
    expect(abierta.body).toMatchObject({ isOpen: true, isOpenEffective: true, closedReason: null });
    await abrir(comerciante, puesto.id, true).expect(200);
    const cerrada = await abrir(comerciante, puesto.id, false).expect(200);
    expect(cerrada.body).toMatchObject({ isOpen: false, closedReason: 'MARCADA_CERRADA' });

    expect(await auditoriaDe(t, 'TIENDA_ABIERTA', puesto.id)).toHaveLength(1);
    const cierres = await auditoriaDe(t, 'TIENDA_CERRADA', puesto.id);
    expect(cierres).toHaveLength(1);
    expect(cierres[0]).toMatchObject({
      actor_id: comerciante.usuario.id,
      details: { causa: 'COMERCIANTE' },
    });
  });

  it('FR-021 en un puesto INACTIVO puede editar la tienda pero no abrirla (409 PUESTO_NO_ACTIVO)', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const { puesto } = await puestoDe(comerciante, 'INACTIVO');
    const detalle = await request(t.http)
      .get(`${API}/me/stalls/${puesto.id}`)
      .set(comerciante.auth)
      .expect(200);
    expect(detalle.body).toMatchObject({ canEditStore: true, canOpenStore: false });

    await editar(comerciante, puesto.id, {
      name: 'Preparando la tienda',
      description: null,
      hours: CON_LUNES,
    }).expect(200);
    const res = await abrir(comerciante, puesto.id, true).expect(409);
    expect(res.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'PUESTO_NO_ACTIVO' },
    });
    // Cerrar una tienda que ya está cerrada no hace nada.
    await abrir(comerciante, puesto.id, false).expect(200);
    expect(await estadoEnBd(t, puesto.id)).toMatchObject({ is_open: false });
  });

  it('FR-021 en un puesto SUSPENDIDO la tienda es de solo lectura: editar, abrir o cerrar responden 409 PUESTO_SUSPENDIDO', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const { puesto } = await puestoDe(comerciante, 'SUSPENDIDO');
    const detalle = await request(t.http)
      .get(`${API}/me/stalls/${puesto.id}`)
      .set(comerciante.auth)
      .expect(200);
    expect(detalle.body).toMatchObject({
      status: 'SUSPENDIDO',
      canEditStore: false,
      canOpenStore: false,
      closedReason: 'PUESTO_SUSPENDIDO',
    });

    const respuestas = [
      await editar(comerciante, puesto.id, { name: 'Intento', description: null, hours: CERRADO }),
      await abrir(comerciante, puesto.id, true),
      await abrir(comerciante, puesto.id, false),
    ];
    for (const res of respuestas) {
      expect(res.status).toBe(409);
      expect(res.body.details).toEqual({ regla: 'PUESTO_SUSPENDIDO' });
    }
    expect(await auditoriaDe(t, 'TIENDA_EDITADA', puesto.id)).toEqual([]);
  });

  it('FR-022 si se suspende la cuenta del comerciante, su tienda abierta deja de contar como abierta sin escribir en stores, y vuelve al reactivarla', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const { puesto } = await puestoDe(comerciante, 'ACTIVO');
    await abrir(comerciante, puesto.id, true).expect(200);
    const [antes] = await t.sql`select * from stores where stall_id = ${puesto.id}`;

    await request(t.http)
      .post(`${API}/users/${comerciante.usuario.id}/suspension`)
      .set(admin.auth)
      .send({ reason: 'Incidencia en revisión' })
      .expect(200);
    const suspendido = await request(t.http)
      .get(`${API}/stalls/${puesto.id}`)
      .set(admin.auth)
      .expect(200);
    expect(suspendido.body).toMatchObject({
      isOpenEffective: false,
      closedReason: 'COMERCIANTE_SUSPENDIDO',
      merchant: { status: 'SUSPENDIDA' },
      store: { isOpen: true, isOpenEffective: false },
    });

    await request(t.http)
      .post(`${API}/users/${comerciante.usuario.id}/reactivation`)
      .set(admin.auth)
      .send({ reason: 'Incidencia aclarada' })
      .expect(200);
    const reactivado = await request(t.http)
      .get(`${API}/stalls/${puesto.id}`)
      .set(admin.auth)
      .expect(200);
    expect(reactivado.body).toMatchObject({ isOpenEffective: true, closedReason: null });
    const [despues] = await t.sql`select * from stores where stall_id = ${puesto.id}`;
    expect(despues).toEqual(antes);
  });

  it('FR-007 si el admin pasa a INACTIVO o SUSPENDIDO un puesto con la tienda abierta, se cierra con su auditoría', async () => {
    const comerciante = await sesionDe(t, 'COMERCIANTE');
    const uno = await puestoDe(comerciante, 'ACTIVO');
    const dos = await puestoDe(comerciante, 'ACTIVO');
    await abrir(comerciante, uno.puesto.id, true).expect(200);
    await abrir(comerciante, dos.puesto.id, true).expect(200);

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

    expect((await estadoEnBd(t, uno.puesto.id))?.is_open).toBe(false);
    expect((await estadoEnBd(t, dos.puesto.id))?.is_open).toBe(false);
    expect((await auditoriaDe(t, 'TIENDA_CERRADA', uno.puesto.id)).at(-1)?.details).toEqual({
      causa: 'PUESTO_INACTIVO',
    });
    expect((await auditoriaDe(t, 'TIENDA_CERRADA', dos.puesto.id)).at(-1)?.details).toEqual({
      causa: 'PUESTO_SUSPENDIDO',
    });
  });
});

describe('FR-007 el cambio de estado y el cierre de la tienda se aplican juntos o no se aplican', () => {
  it('FR-007 si cerrar la tienda falla, ni el estado del puesto ni la tienda cambian y no queda auditoría del cambio', async () => {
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
      const comerciante = await sesionDe(t, 'COMERCIANTE');
      const sector = await crearSector(t, admin);
      const puesto = await crearPuesto(t, admin, { sectorId: sector.id });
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
      await request(t.http)
        .put(`${API}/me/stalls/${puesto.id}/store/open`)
        .set(comerciante.auth)
        .send({ isOpen: true })
        .expect(200);

      await request(t.http)
        .put(`${API}/stalls/${puesto.id}/status`)
        .set(admin.auth)
        .send({ status: 'SUSPENDIDO', reason: MOTIVO })
        .expect(500);

      expect(await estadoEnBd(t, puesto.id)).toMatchObject({ status: 'ACTIVO', is_open: true });
      const cambios = await auditoriaDe(t, 'PUESTO_ESTADO_CAMBIADO', puesto.id);
      expect(cambios.map((c) => c.details.estadoNuevo)).toEqual(['ACTIVO']);
    } finally {
      await t.cerrar();
    }
  });
});
