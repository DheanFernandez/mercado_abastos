import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { crearCategoria, crearProducto, puestoDe } from './setup/catalogo.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Spec 011 (B3): categorías con slug, imagen y orden; edición solo del ADMIN y auditada.

describe('categorías v2 (spec 011)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let cliente: SesionDePrueba;

  const patch = (id: string, cuerpo: object, quien = admin) =>
    request(t.http).patch(`${API}/categories/${id}`).set(quien.auth).send(cuerpo);

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
    cliente = await sesionDe(t, 'CLIENTE');
  });
  afterAll(async () => {
    await t.cerrar();
  });

  it('el nombre se normaliza y el slug se deriva sin tildes ni mayúsculas', async () => {
    const c = (await crearCategoria(t, admin, '  LÁCTEOS y HUEVOS ')) as unknown as {
      id: string;
      name: string;
      slug: string;
    };
    expect(c.name).toBe('Lácteos y huevos');
    expect(c.slug).toBe('lacteos-y-huevos');
  });

  it('dos categorías van en orden de creación y el admin puede cambiar slug, imagen y orden', async () => {
    const a = (await crearCategoria(t, admin, 'Orden uno')) as unknown as {
      id: string;
      order: number;
    };
    const b = (await crearCategoria(t, admin, 'Orden dos')) as unknown as {
      id: string;
      order: number;
    };
    expect(b.order).toBeGreaterThan(a.order);
    const res = await patch(b.id, {
      slug: 'dos-nuevo',
      imageUrl: '/images/categorias/dos.jpg',
      order: 1,
    }).expect(200);
    expect(res.body).toMatchObject({
      slug: 'dos-nuevo',
      imageUrl: '/images/categorias/dos.jpg',
      order: 1,
    });
    const lista = await request(t.http).get(`${API}/categories`).set(admin.auth).expect(200);
    const slugs = (lista.body as { slug: string }[]).map((x) => x.slug);
    expect(slugs.indexOf('dos-nuevo')).toBeLessThan(slugs.indexOf('orden-uno'));
  });

  it('un slug repetido responde 409 y un slug mal formado 400', async () => {
    const a = (await crearCategoria(t, admin, 'Repetida uno')) as unknown as {
      id: string;
      slug: string;
    };
    const b = (await crearCategoria(t, admin, 'Repetida dos')) as unknown as { id: string };
    await patch(b.id, { slug: a.slug }).expect(409);
    await patch(b.id, { slug: 'Con Espacios' }).expect(400);
  });

  it('editar queda auditado como CATEGORIA_EDITADA con los campos cambiados', async () => {
    const c = (await crearCategoria(t, admin, 'Auditada')) as unknown as { id: string };
    await patch(c.id, { order: 77 }).expect(200);
    const filas = await t.sql<{ details: { campos?: string[] } }[]>`
      select details from audit_log where action = 'CATEGORIA_EDITADA' and entity_id = ${c.id}`;
    expect(filas).toHaveLength(1);
    expect(filas[0]!.details.campos).toContain('orden');
  });

  it('un CLIENTE no puede editar categorías (403)', async () => {
    const c = (await crearCategoria(t, admin, 'Ajena')) as unknown as { id: string };
    await patch(c.id, { order: 5 }, cliente).expect(403);
  });

  it('la lista pública solo trae categorías con algún producto disponible (stock > 0)', async () => {
    const m = await sesionDe(t, 'COMERCIANTE');
    const puesto = await puestoDe(t, admin, m);
    const conStock = await crearCategoria(t, admin, 'Publica con stock');
    const agotada = await crearCategoria(t, admin, 'Publica agotada');
    const vacia = await crearCategoria(t, admin, 'Publica vacia');
    await crearProducto(t, m, puesto.id, conStock.id, { stock: '5.000' });
    await crearProducto(t, m, puesto.id, agotada.id, { stock: '0.000' });
    const res = await request(t.http)
      .get(`${API}/marketplace/categories`)
      .set(desdeIp(ipAleatoria()))
      .expect(200);
    const ids = (res.body as { id: string }[]).map((c) => c.id);
    expect(ids).toContain(conStock.id);
    for (const oculta of [agotada.id, vacia.id]) expect(ids).not.toContain(oculta);
  });
});
