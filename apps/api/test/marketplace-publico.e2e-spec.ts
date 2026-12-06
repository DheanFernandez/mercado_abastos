import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  almacenDe,
  crearCategoria,
  crearProducto,
  puestoDe,
  type CategoriaCreada,
  type ProductoCreado,
} from './setup/catalogo.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { API } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Marketplace público (specs 005+006, historia 1): sin sesión, solo puestos y productos visibles.

describe('marketplace público (H1)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let m1: SesionDePrueba;
  let m2: SesionDePrueba;
  let p1: { id: string; code: string };
  let p2: { id: string; code: string };
  let frutas: CategoriaCreada;
  let verduras: CategoriaCreada;
  let antigua: CategoriaCreada;

  /** GET público desde una IP distinta para no consumir el límite por IP entre pruebas. */
  const get = (ruta: string, ip = ipAleatoria()) =>
    request(t.http).get(`${API}${ruta}`).set(desdeIp(ip));

  const estadoPuesto = (puestoId: string, status: string) =>
    request(t.http)
      .put(`${API}/stalls/${puestoId}/status`)
      .set(admin.auth)
      .send({ status, ...(status === 'SUSPENDIDO' && { reason: 'Reclamo grave de un cliente' }) })
      .expect(200);

  const producto = (m: SesionDePrueba, puesto: { id: string }, cat: CategoriaCreada, datos = {}) =>
    crearProducto(t, m, puesto.id, cat.id, datos);

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
    m1 = await sesionDe(t, 'COMERCIANTE');
    m2 = await sesionDe(t, 'COMERCIANTE');
    p1 = await puestoDe(t, admin, m1);
    p2 = await puestoDe(t, admin, m2);
    frutas = await crearCategoria(t, admin, 'Frutas');
    verduras = await crearCategoria(t, admin, 'Verduras');
    antigua = await crearCategoria(t, admin, 'Antigua');
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-001 el listado solo muestra puestos ACTIVOS con comerciante ACTIVO', async () => {
    const inactivo = await puestoDe(t, admin, await sesionDe(t, 'COMERCIANTE'));
    await estadoPuesto(inactivo.id, 'INACTIVO');
    const suspendido = await puestoDe(t, admin, await sesionDe(t, 'COMERCIANTE'));
    await estadoPuesto(suspendido.id, 'SUSPENDIDO');
    const mSusp = await sesionDe(t, 'COMERCIANTE');
    const deMSusp = await puestoDe(t, admin, mSusp);
    await t.sql`update users set status = 'SUSPENDIDA' where id = ${mSusp.usuario.id}`;

    const res = await get('/marketplace/stores').expect(200);
    const ids = (res.body as { stallId: string }[]).map((s) => s.stallId);
    expect(ids).toContain(p1.id);
    expect(ids).toContain(p2.id);
    for (const oculto of [inactivo.id, suspendido.id, deMSusp.id])
      expect(ids).not.toContain(oculto);
    expect(res.body[0]).toEqual({
      stallId: expect.any(String),
      code: expect.any(String),
      name: expect.any(String),
      description: null,
      imageUrl: null,
      sectorName: expect.any(String),
    });
    expect(res.headers['cache-control']).toBe('public, s-maxage=60, stale-while-revalidate=120');
  });

  it('FR-005 la tienda pública y su 404 idéntico (inactiva, suspendida, comerciante suspendido, inexistente, id no UUID)', async () => {
    const ok = await get(`/marketplace/stores/${p1.id}`).expect(200);
    expect(ok.body).toMatchObject({ stallId: p1.id, code: p1.code });
    expect(ok.headers['cache-control']).toBe('no-store');

    const inactivo = await puestoDe(t, admin, await sesionDe(t, 'COMERCIANTE'));
    await estadoPuesto(inactivo.id, 'INACTIVO');
    const suspendido = await puestoDe(t, admin, await sesionDe(t, 'COMERCIANTE'));
    await estadoPuesto(suspendido.id, 'SUSPENDIDO');
    const mSusp = await sesionDe(t, 'COMERCIANTE');
    const deMSusp = await puestoDe(t, admin, mSusp);
    await t.sql`update users set status = 'SUSPENDIDA' where id = ${mSusp.usuario.id}`;

    const respuestas = await Promise.all(
      [inactivo.id, suspendido.id, deMSusp.id, randomUUID(), 'no-es-uuid'].map((id) =>
        get(`/marketplace/stores/${id}`),
      ),
    );
    for (const r of respuestas) {
      expect(r.status).toBe(404);
      expect(r.body).toEqual(respuestas[0]!.body);
      expect(r.headers['content-type']).toBe(respuestas[0]!.headers['content-type']);
      expect(r.headers['cache-control']).toBe('no-store');
    }
    expect(respuestas[0]!.body).toMatchObject({ statusCode: 404, code: 'NO_ENCONTRADO' });
  });

  it('FR-002 los productos de la tienda son solo los ACTIVOS y se filtran por categoría', async () => {
    const platano = await producto(m1, p1, frutas, { name: 'Plátano de seda', priceCents: 350 });
    const limon = await producto(m1, p1, frutas, { name: 'Limón sutil' });
    const lechuga = await producto(m1, p1, verduras, { name: 'Lechuga americana' });
    const apagado = await producto(m1, p1, frutas, { name: 'Fresa apagada' });
    await request(t.http)
      .put(`${API}/me/stalls/${p1.id}/products/${apagado.id}/status`)
      .set(m1.auth)
      .send({ status: 'INACTIVO' })
      .expect(200);
    await producto(m2, p2, frutas, { name: 'Mango de otra tienda' });

    const todos = await get(`/marketplace/stores/${p1.id}/products`).expect(200);
    const nombres = (todos.body.items as { name: string }[]).map((p) => p.name);
    expect(nombres).toEqual(
      expect.arrayContaining(['Plátano de seda', 'Limón sutil', 'Lechuga americana']),
    );
    expect(nombres).not.toContain('Fresa apagada');
    expect(nombres).not.toContain('Mango de otra tienda');
    expect(todos.headers['cache-control']).toBe('public, s-maxage=60, stale-while-revalidate=120');

    const soloVerduras = await get(
      `/marketplace/stores/${p1.id}/products?categoryId=${verduras.id}`,
    ).expect(200);
    expect((soloVerduras.body.items as { id: string }[]).map((p) => p.id)).toEqual([lechuga.id]);
    expect(platano.id).toBeTruthy();
    expect(limon.id).toBeTruthy();
  });

  it('FR-002 los productos de una tienda no pública responden 404', async () => {
    const inactivo = await puestoDe(t, admin, await sesionDe(t, 'COMERCIANTE'));
    await estadoPuesto(inactivo.id, 'INACTIVO');
    const a = await get(`/marketplace/stores/${inactivo.id}/products`).expect(404);
    const b = await get(`/marketplace/stores/${randomUUID()}/products`).expect(404);
    expect(a.body).toEqual(b.body);
  });

  it('FR-002 la búsqueda no distingue mayúsculas ni tildes, en la tienda y en todo el mercado', async () => {
    for (const q of ['platano', 'PLÁTANO', 'Platano de', 'plátano']) {
      const tienda = await get(
        `/marketplace/stores/${p1.id}/products?q=${encodeURIComponent(q)}`,
      ).expect(200);
      expect(
        (tienda.body.items as { name: string }[]).map((p) => p.name),
        q,
      ).toContain('Plátano de seda');
      const global = await get(`/marketplace/products?q=${encodeURIComponent(q)}`).expect(200);
      expect(
        (global.body.items as { name: string }[]).map((p) => p.name),
        q,
      ).toContain('Plátano de seda');
    }
    const sinResultados = await get('/marketplace/products?q=zzzzqqqq').expect(200);
    expect(sinResultados.body).toEqual({ items: [], nextCursor: null, total: 0 });
  });

  it('FR-002 los comodines % _ y la barra de la búsqueda se tratan como texto', async () => {
    await producto(m1, p1, frutas, { name: 'Oferta 100% jugo' });
    for (const q of ['%', '_', '\\', '100%']) {
      const res = await get(`/marketplace/products?q=${encodeURIComponent(q)}`).expect(200);
      const nombres = (res.body.items as { name: string }[]).map((p) => p.name);
      if (q === '100%') expect(nombres).toEqual(['Oferta 100% jugo']);
      else
        expect(
          nombres.every((n) => n.includes(q)),
          q,
        ).toBe(true);
    }
  });

  it('FR-003 la búsqueda global pagina por cursor sin repetir ni omitir y combina con la categoría', async () => {
    const mp = await sesionDe(t, 'COMERCIANTE');
    const pp = await puestoDe(t, admin, mp);
    const creados: ProductoCreado[] = [];
    for (let i = 1; i <= 30; i++) {
      creados.push(
        await producto(mp, pp, antigua, { name: `Producto ${String(i).padStart(2, '0')}` }),
      );
    }
    const vistos: string[] = [];
    let cursor: string | null = null;
    let paginas = 0;
    do {
      const url: string = `/marketplace/products?categoryId=${antigua.id}&limit=10${cursor ? `&after=${cursor}` : ''}`;
      const res = await get(url).expect(200);
      vistos.push(...(res.body.items as { id: string }[]).map((p) => p.id));
      cursor = res.body.nextCursor as string | null;
      paginas++;
    } while (cursor && paginas < 10);
    expect(paginas).toBe(3);
    expect(vistos).toHaveLength(30);
    expect(new Set(vistos).size).toBe(30);
    expect(vistos).toEqual(creados.map((c) => c.id)); // orden por nombre

    await get('/marketplace/products?after=cursor-manipulado').expect(400);
    await get('/marketplace/products?limit=0').expect(400);
    await get('/marketplace/products?limit=51').expect(400);
    await get('/marketplace/products?categoryId=no-uuid').expect(400);
  });

  it('FR-004 el detalle: imágenes (principal primero), precio, modo de venta, disponibilidad y nunca el stock', async () => {
    const p = await producto(m1, p1, frutas, {
      name: 'Papaya con fotos',
      priceCents: 480,
      stock: '4.000',
    });
    const ruta = () => `puestos/${p1.id}/productos/${p.id}/${randomUUID()}.webp`;
    const [r1, r2, r3] = [ruta(), ruta(), ruta()];
    await t.sql`insert into product_images (product_id, path, position, is_primary) values
      (${p.id}, ${r1}, 1, false), (${p.id}, ${r2}, 2, true), (${p.id}, ${r3}, 3, false)`;

    const res = await get(`/marketplace/products/${p.id}`).expect(200);
    const base = almacenDe(t).urlPublica(r2);
    expect(res.body).toMatchObject({
      id: p.id,
      name: 'Papaya con fotos',
      saleMode: 'POR_KILO',
      priceCents: 480,
      available: true,
      imageUrl: base,
      category: { id: frutas.id, name: 'Frutas' },
      store: { stallId: p1.id, code: p1.code },
    });
    expect(res.body.images).toHaveLength(3);
    expect(res.body.images[0]).toEqual({ url: base, isPrimary: true });
    expect(res.headers['cache-control']).toBe('no-store');
    const texto = JSON.stringify(res.body);
    expect(texto).not.toMatch(/"stock"|"status"|4\.000/);
  });

  it('FR-004 sin imágenes el imageUrl es nulo (marcador genérico en la web)', async () => {
    const p = await producto(m1, p1, frutas, { name: 'Sandía sin foto' });
    const res = await get(`/marketplace/products/${p.id}`).expect(200);
    expect(res.body.imageUrl).toBeNull();
    expect(res.body.images).toEqual([]);
  });

  it('FR-004 available es falso con stock 0 y con menos de la cantidad mínima (0,1 kg); por unidad desde 1', async () => {
    const agotado = await producto(m1, p1, frutas, { name: 'Kiwi agotado', stock: '0.000' });
    const poco = await producto(m1, p1, frutas, { name: 'Kiwi poco', stock: '0.100' });
    const justo = await producto(m1, p1, frutas, { name: 'Kiwi justo', stock: '0.250' });
    const unidad = await producto(m1, p1, frutas, {
      name: 'Palta por unidad',
      saleMode: 'POR_UNIDAD',
      presentation: 'unidad',
      stock: '1',
    });
    const sinUnidad = await producto(m1, p1, frutas, {
      name: 'Palta sin stock',
      saleMode: 'POR_UNIDAD',
      presentation: 'unidad',
      stock: '0',
    });
    const disponible = async (id: string) =>
      ((await get(`/marketplace/products/${id}`).expect(200)).body as { available: boolean })
        .available;
    expect(await disponible(agotado.id)).toBe(false);
    expect(await disponible(poco.id)).toBe(false);
    expect(await disponible(justo.id)).toBe(true);
    expect(await disponible(unidad.id)).toBe(true);
    expect(await disponible(sinUnidad.id)).toBe(false);
  });

  it('FR-005 el detalle de un producto inactivo, de puesto no ACTIVO o inexistente es un 404 idéntico', async () => {
    const mx = await sesionDe(t, 'COMERCIANTE');
    const px = await puestoDe(t, admin, mx);
    const deSuspendido = await producto(mx, px, frutas, { name: 'De puesto suspendido' });
    await estadoPuesto(px.id, 'SUSPENDIDO');
    const inactivo = await producto(m1, p1, frutas, { name: 'Producto inactivo' });
    await request(t.http)
      .put(`${API}/me/stalls/${p1.id}/products/${inactivo.id}/status`)
      .set(m1.auth)
      .send({ status: 'INACTIVO' })
      .expect(200);
    const respuestas = await Promise.all(
      [inactivo.id, deSuspendido.id, randomUUID(), 'no-es-uuid'].map((id) =>
        get(`/marketplace/products/${id}`),
      ),
    );
    for (const r of respuestas) {
      expect(r.status).toBe(404);
      expect(r.body).toEqual(respuestas[0]!.body);
      expect(r.headers['content-type']).toBe(respuestas[0]!.headers['content-type']);
      expect(r.headers['cache-control']).toBe('no-store');
    }
    expect(respuestas[0]!.body).toMatchObject({ statusCode: 404, code: 'NO_ENCONTRADO' });
  });

  it('FR-003 las categorías públicas son las que tienen un producto visible, estén activas o no', async () => {
    const vacia = await crearCategoria(t, admin, 'Sin productos');
    await request(t.http)
      .patch(`${API}/categories/${antigua.id}`)
      .set(admin.auth)
      .send({ isActive: false })
      .expect(200);
    const res = await get('/marketplace/categories').expect(200);
    const ids = (res.body as { id: string }[]).map((c) => c.id);
    expect(ids).toContain(frutas.id);
    expect(ids).toContain(verduras.id);
    expect(ids).toContain(antigua.id); // desactivada pero con productos visibles
    expect(ids).not.toContain(vacia.id);
    expect(res.headers['cache-control']).toBe('public, s-maxage=60, stale-while-revalidate=120');
  });

  it('FR-007 lookup devuelve precio y disponibilidad vigentes solo de los visibles y valida la entrada', async () => {
    const visible = await producto(m2, p2, frutas, {
      name: 'Uva para el carrito',
      priceCents: 700,
    });
    const inactivo = await producto(m2, p2, frutas, { name: 'Uva inactiva' });
    await request(t.http)
      .put(`${API}/me/stalls/${p2.id}/products/${inactivo.id}/status`)
      .set(m2.auth)
      .send({ status: 'INACTIVO' })
      .expect(200);
    const res = await get(
      `/marketplace/products/lookup?ids=${visible.id},${inactivo.id},${randomUUID()}`,
    ).expect(200);
    expect(res.body).toHaveLength(1);
    expect(res.body[0]).toMatchObject({ id: visible.id, priceCents: 700, available: true });
    expect(res.headers['cache-control']).toBe('no-store');
    await get('/marketplace/products/lookup').expect(400);
    await get('/marketplace/products/lookup?ids=a,b').expect(400);
    const muchos = Array.from({ length: 51 }, () => randomUUID()).join(',');
    await get(`/marketplace/products/lookup?ids=${muchos}`).expect(400);
  });

  it('Principio IX el límite por IP de los endpoints públicos responde 429 con Retry-After', async () => {
    const ip = ipAleatoria();
    let ultimo = 200;
    for (let i = 0; i < 125 && ultimo === 200; i++) {
      ultimo = (await get('/marketplace/categories', ip)).status;
    }
    expect(ultimo).toBe(429);
    const bloqueado = await get('/marketplace/categories', ip).expect(429);
    expect(bloqueado.headers['retry-after']).toBeDefined();
    expect(bloqueado.body).toMatchObject({ code: 'DEMASIADAS_PETICIONES' });
  });
});
