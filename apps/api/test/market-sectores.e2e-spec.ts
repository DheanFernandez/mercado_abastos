import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, auditoriaDe, crearPuesto, crearSector } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Historia 1, escenarios 1, 2 y 8 (FR-001, FR-002, FR-029).

describe('sectores del mercado (H1)', () => {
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

  it('FR-001 el admin crea un sector, aparece en la lista sin puestos y queda auditado SECTOR_CREADO', async () => {
    const res = await request(t.http)
      .post(`${API}/sectors`)
      .set(admin.auth)
      .send({ name: '  Carnes  ', description: 'Res, cerdo y aves' })
      .expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      name: 'Carnes',
      description: 'Res, cerdo y aves',
      stallCount: 0,
    });

    const lista = await request(t.http).get(`${API}/sectors`).set(admin.auth).expect(200);
    expect(lista.body).toContainEqual(res.body);

    const [registro] = await auditoriaDe(t, 'SECTOR_CREADO', res.body.id);
    expect(registro).toMatchObject({
      actor_id: admin.usuario.id,
      entity_type: 'SECTOR',
      result: 'OK',
      details: { nombre: 'Carnes' },
    });
  });

  it('FR-001 un nombre repetido sin distinguir mayúsculas ni espacios extremos responde 409 NOMBRE_EN_USO', async () => {
    await crearSector(t, admin, 'Verduras');
    const res = await request(t.http)
      .post(`${API}/sectors`)
      .set(admin.auth)
      .send({ name: ' verduras ' })
      .expect(409);
    expect(res.body).toMatchObject({ statusCode: 409, code: 'NOMBRE_EN_USO' });
  });

  it('FR-001 la lista sale ordenada por nombre y cuenta los puestos de cada sector', async () => {
    const zeta = await crearSector(t, admin, 'Zona de abarrotes');
    const alfa = await crearSector(t, admin, 'Aves y huevos');
    await crearPuesto(t, admin, { sectorId: zeta.id });
    await crearPuesto(t, admin, { sectorId: zeta.id });

    const { body } = await request(t.http).get(`${API}/sectors`).set(admin.auth).expect(200);
    const nombres = (body as { name: string }[]).map((s) => s.name);
    expect(nombres).toEqual([...nombres].sort((a, b) => a.localeCompare(b, 'es')));
    expect(body).toContainEqual(expect.objectContaining({ id: zeta.id, stallCount: 2 }));
    expect(body).toContainEqual(expect.objectContaining({ id: alfa.id, stallCount: 0 }));
  });

  it('FR-001 renombrar audita SECTOR_EDITADO con antes y después; sin cambios no audita', async () => {
    const sector = await crearSector(t, admin, 'Frutas');
    const res = await request(t.http)
      .patch(`${API}/sectors/${sector.id}`)
      .set(admin.auth)
      .send({ name: 'Frutas y jugos' })
      .expect(200);
    expect(res.body).toMatchObject({ id: sector.id, name: 'Frutas y jugos' });

    await request(t.http)
      .patch(`${API}/sectors/${sector.id}`)
      .set(admin.auth)
      .send({ name: 'Frutas y jugos' })
      .expect(200);

    const registros = await auditoriaDe(t, 'SECTOR_EDITADO', sector.id);
    expect(registros).toHaveLength(1);
    expect(registros[0]!.details).toEqual({
      cambios: { name: { antes: 'Frutas', despues: 'Frutas y jugos' } },
    });
  });

  it('FR-001 renombrar a un nombre en uso responde 409 NOMBRE_EN_USO', async () => {
    await crearSector(t, admin, 'Pescados');
    const otro = await crearSector(t, admin, 'Mariscos');
    const res = await request(t.http)
      .patch(`${API}/sectors/${otro.id}`)
      .set(admin.auth)
      .send({ name: 'PESCADOS' })
      .expect(409);
    expect(res.body.code).toBe('NOMBRE_EN_USO');
  });

  it('FR-002 eliminar un sector vacío responde 204 y audita SECTOR_ELIMINADO', async () => {
    const sector = await crearSector(t, admin, 'Temporal');
    await request(t.http).delete(`${API}/sectors/${sector.id}`).set(admin.auth).expect(204);
    const lista = await request(t.http).get(`${API}/sectors`).set(admin.auth).expect(200);
    expect((lista.body as { id: string }[]).some((s) => s.id === sector.id)).toBe(false);
    const [registro] = await auditoriaDe(t, 'SECTOR_ELIMINADO', sector.id);
    expect(registro?.details).toEqual({ nombre: 'Temporal' });
  });

  it('FR-002 eliminar un sector con puestos responde 409 SECTOR_CON_PUESTOS y no lo borra', async () => {
    const sector = await crearSector(t, admin, 'Con puestos');
    await crearPuesto(t, admin, { sectorId: sector.id });
    const res = await request(t.http)
      .delete(`${API}/sectors/${sector.id}`)
      .set(admin.auth)
      .expect(409);
    expect(res.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'SECTOR_CON_PUESTOS' },
    });
    const lista = await request(t.http).get(`${API}/sectors`).set(admin.auth).expect(200);
    expect((lista.body as { id: string }[]).some((s) => s.id === sector.id)).toBe(true);
  });

  it('FR-001 editar o eliminar un sector inexistente responde 404 NO_ENCONTRADO', async () => {
    const id = randomUUID();
    const editar = await request(t.http)
      .patch(`${API}/sectors/${id}`)
      .set(admin.auth)
      .send({ name: 'Nada' })
      .expect(404);
    expect(editar.body.code).toBe('NO_ENCONTRADO');
    await request(t.http).delete(`${API}/sectors/${id}`).set(admin.auth).expect(404);
  });

  it('FR-031 un nombre inválido responde 400 VALIDACION con el campo', async () => {
    const res = await request(t.http)
      .post(`${API}/sectors`)
      .set(admin.auth)
      .send({ name: 'A' })
      .expect(400);
    expect(res.body).toMatchObject({
      code: 'VALIDACION',
      details: { campos: [expect.objectContaining({ campo: 'name' })] },
    });
  });
});
