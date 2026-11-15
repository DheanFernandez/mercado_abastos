import { randomUUID } from 'node:crypto';
import request from 'supertest';
import {
  almacenDe,
  crearCategoria,
  crearProducto,
  productoEnBd,
  puestoDe,
} from './setup/catalogo.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, auditoriaDe } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Historia 3, imágenes de producto (FR-015 a FR-019, FR-027, SC-004, SC-005).

describe('imágenes de producto (H3)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let comerciante: SesionDePrueba;
  let puesto: { id: string; code: string };
  let categoriaId: string;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
    comerciante = await sesionDe(t, 'COMERCIANTE');
    puesto = await puestoDe(t, admin, comerciante);
    categoriaId = (await crearCategoria(t, admin, 'Frutas')).id;
  });

  afterEach(() => {
    almacenDe(t).restablecer();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const base = (productoId: string, puestoId = puesto.id) =>
    `${API}/me/stalls/${puestoId}/products/${productoId}`;
  const permiso = (productoId: string, cuerpo: Record<string, unknown> = {}, quien = comerciante) =>
    request(t.http)
      .post(`${base(productoId)}/images/upload-url`)
      .set(quien.auth)
      .send({ contentType: 'image/webp', sizeBytes: 5000, ...cuerpo });
  const confirmar = (
    productoId: string,
    path: unknown,
    quien = comerciante,
    puestoId = puesto.id,
  ) =>
    request(t.http)
      .post(`${base(productoId, puestoId)}/images`)
      .set(quien.auth)
      .send({ path });
  const nuevoProducto = (datos: Record<string, unknown> = {}) =>
    crearProducto(t, comerciante, puesto.id, categoriaId, datos);

  /** Pide el permiso y simula la subida del navegador; devuelve la ruta. */
  async function subir(productoId: string, tipo = 'image/webp', bytes = 5000): Promise<string> {
    const res = await permiso(productoId, { contentType: tipo, sizeBytes: bytes }).expect(200);
    almacenDe(t).simularSubida(res.body.path, tipo, bytes);
    return res.body.path as string;
  }
  async function subirYConfirmar(productoId: string) {
    const ruta = await subir(productoId);
    const res = await confirmar(productoId, ruta).expect(201);
    return { ruta, imagen: res.body as { id: string; isPrimary: boolean; position: number } };
  }
  const imagenesEnBd = (productoId: string) =>
    t.sql<{ id: string; path: string; position: number; is_primary: boolean }[]>`
      select id, path, position, is_primary from product_images
      where product_id = ${productoId} order by position`;

  it('FR-015 el permiso devuelve una ruta bajo el puesto y el producto, la URL firmada y su caducidad', async () => {
    const producto = await nuevoProducto();
    const res = await permiso(producto.id).expect(200);
    expect(res.body).toEqual({
      uploadUrl: expect.any(String),
      token: expect.any(String),
      path: expect.stringMatching(
        new RegExp(`^puestos/${puesto.id}/productos/${producto.id}/[0-9a-f-]{36}\\.webp$`),
      ),
      expiresAt: expect.any(String),
    });
    expect(almacenDe(t).firmadas.has(res.body.path)).toBe(true);
    // El nombre lo decide la API: dos permisos dan rutas distintas.
    const otra = await permiso(producto.id).expect(200);
    expect(otra.body.path).not.toBe(res.body.path);
    // Pedir un permiso no crea nada visible.
    expect(await imagenesEnBd(producto.id)).toHaveLength(0);
  });

  it('FR-015 un tipo o tamaño inválido responde 400 sin emitir permiso', async () => {
    const producto = await nuevoProducto();
    const antes = almacenDe(t).firmadas.size;
    for (const cuerpo of [
      { contentType: 'image/gif' },
      { contentType: 'application/pdf' },
      { sizeBytes: 2_097_153 },
      { sizeBytes: 0 },
      { sizeBytes: -5 },
      { sizeBytes: '5000' },
      { extra: 1 },
    ]) {
      const res = await permiso(producto.id, cuerpo).expect(400);
      expect(res.body.code).toBe('VALIDACION');
    }
    await request(t.http)
      .post(`${base(producto.id)}/images/upload-url`)
      .set(comerciante.auth)
      .send({})
      .expect(400);
    expect(almacenDe(t).firmadas.size).toBe(antes);
  });

  it('FR-015 FR-017 con 3 imágenes ya no se emite permiso (409 LIMITE_IMAGENES)', async () => {
    const producto = await nuevoProducto();
    for (let i = 0; i < 3; i++) await subirYConfirmar(producto.id);
    const antes = almacenDe(t).firmadas.size;
    const res = await permiso(producto.id).expect(409);
    expect(res.body).toMatchObject({
      code: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'LIMITE_IMAGENES' },
    });
    expect(almacenDe(t).firmadas.size).toBe(antes);
  });

  it('FR-016 FR-017 FR-026 confirmar registra la imagen como principal, la devuelve con su URL pública y audita IMAGEN_SUBIDA', async () => {
    const producto = await nuevoProducto();
    const ruta = await subir(producto.id);
    const res = await confirmar(producto.id, ruta).expect(201);
    expect(res.body).toEqual({
      id: expect.any(String),
      path: ruta,
      url: expect.stringContaining(ruta),
      position: 1,
      isPrimary: true,
    });

    const [registro] = await auditoriaDe(t, 'IMAGEN_SUBIDA', producto.id);
    expect(registro).toMatchObject({
      actor_id: comerciante.usuario.id,
      entity_type: 'PRODUCTO',
      result: 'OK',
      details: { puestoId: puesto.id, productoId: producto.id, ruta },
    });
    // FR-027: ni la dirección firmada ni su token se auditan.
    const permisoEmitido = almacenDe(t).firmadas.get(ruta)!;
    expect(JSON.stringify(registro?.details)).not.toContain(permisoEmitido);
    expect(JSON.stringify(registro?.details)).not.toMatch(/token|upload|sign/i);

    const detalle = await request(t.http).get(base(producto.id)).set(comerciante.auth).expect(200);
    expect(detalle.body.images).toHaveLength(1);
    expect(detalle.body.primaryImageUrl).toBe(res.body.url);
    const lista = await request(t.http)
      .get(`${API}/me/stalls/${puesto.id}/products?q=${encodeURIComponent(producto.name)}`)
      .set(comerciante.auth)
      .expect(200);
    expect(lista.body[0].primaryImageUrl).toBe(res.body.url);
  });

  it('FR-016 confirmar dos veces la misma ruta responde 200 con la existente, sin duplicar ni auditar de nuevo', async () => {
    const producto = await nuevoProducto();
    const { ruta, imagen } = await subirYConfirmar(producto.id);
    const otra = await confirmar(producto.id, ruta).expect(200);
    expect(otra.body.id).toBe(imagen.id);
    expect(await imagenesEnBd(producto.id)).toHaveLength(1);
    expect(await auditoriaDe(t, 'IMAGEN_SUBIDA', producto.id)).toHaveLength(1);
  });

  it('RB-01 SC-004 FR-016 una ruta de otro puesto, de otro producto o mal formada se rechaza con 400 y no registra ni borra nada', async () => {
    const otroComerciante = await sesionDe(t, 'COMERCIANTE');
    const otroPuesto = await puestoDe(t, admin, otroComerciante);
    const ajeno = await crearProducto(t, otroComerciante, otroPuesto.id, categoriaId);
    const mio = await nuevoProducto();
    const otroMio = await nuevoProducto();

    // Rutas que el otro comerciante sí subió de verdad (existen en el almacén) y una mía de otro producto.
    const rutaAjena = `puestos/${otroPuesto.id}/productos/${ajeno.id}/${randomUUID()}.webp`;
    const rutaDeOtroProducto = `puestos/${puesto.id}/productos/${otroMio.id}/${randomUUID()}.webp`;
    const rutaDeTienda = `puestos/${puesto.id}/tienda/${randomUUID()}.webp`;
    const mezclada = `puestos/${otroPuesto.id}/productos/${mio.id}/${randomUUID()}.webp`;
    for (const ruta of [rutaAjena, rutaDeOtroProducto, rutaDeTienda, mezclada]) {
      almacenDe(t).simularSubida(ruta, 'image/webp', 100);
    }
    const malas = [
      rutaAjena,
      rutaDeOtroProducto,
      rutaDeTienda,
      mezclada,
      `puestos/${puesto.id}/productos/${mio.id}/../${randomUUID()}.webp`,
      `puestos/${puesto.id}/productos/${mio.id}//${randomUUID()}.webp`,
      `puestos/${puesto.id}/productos/${mio.id}/${randomUUID()}.gif`,
      `puestos/${puesto.id}/productos/${mio.id}/${randomUUID()}.webp?token=abc`,
      'otro-bucket/x.webp',
      '',
    ];
    for (const ruta of malas) {
      const res = await confirmar(mio.id, ruta).expect(400);
      expect(res.body.code).toBe('VALIDACION');
      expect(res.body.details.campos[0]).toMatchObject({ campo: 'path' });
    }
    expect(await imagenesEnBd(mio.id)).toHaveLength(0);
    expect(await imagenesEnBd(otroMio.id)).toHaveLength(0);
    expect(await imagenesEnBd(ajeno.id)).toHaveLength(0);
    expect(almacenDe(t).borrados).toEqual([]);
    for (const ruta of [rutaAjena, rutaDeOtroProducto, rutaDeTienda, mezclada]) {
      expect(await almacenDe(t).info(ruta)).not.toBeNull();
    }
    expect(await auditoriaDe(t, 'IMAGEN_SUBIDA', mio.id)).toHaveLength(0);
    for (const ruta of malas)
      expect(await t.sql`select 1 from product_images where path = ${ruta}`).toHaveLength(0);
  });

  it('FR-016 un objeto que no existe en el almacenamiento responde 400 y no registra nada', async () => {
    const producto = await nuevoProducto();
    const res = await permiso(producto.id).expect(200);
    // El navegador nunca subió el archivo.
    const noSubida = await confirmar(producto.id, res.body.path).expect(400);
    expect(noSubida.body.details.campos[0]).toMatchObject({ campo: 'path' });
    expect(await imagenesEnBd(producto.id)).toHaveLength(0);
    // Una ruta con la forma correcta que nunca se emitió.
    const inventada = `puestos/${puesto.id}/productos/${producto.id}/${randomUUID()}.webp`;
    await confirmar(producto.id, inventada).expect(400);
    expect(await imagenesEnBd(producto.id)).toHaveLength(0);
  });

  it('FR-016 un objeto de tipo o tamaño real inválido se borra del almacenamiento y responde 400', async () => {
    const producto = await nuevoProducto();
    const casos: [string, number][] = [
      ['image/gif', 100],
      ['text/html', 100],
      ['image/png', 100],
      ['image/webp', 2_097_153],
      ['image/webp', 0],
    ];
    for (const [tipo, bytes] of casos) {
      const res = await permiso(producto.id).expect(200);
      almacenDe(t).simularSubida(res.body.path, tipo, bytes);
      await confirmar(producto.id, res.body.path).expect(400);
      expect(await almacenDe(t).info(res.body.path)).toBeNull();
      expect(almacenDe(t).borrados).toContain(res.body.path);
    }
    expect(await imagenesEnBd(producto.id)).toHaveLength(0);
  });

  it('SC-005 FR-017 cinco confirmaciones simultáneas dejan exactamente 3 imágenes, posiciones distintas y una sola principal', async () => {
    for (let ronda = 0; ronda < 4; ronda++) {
      const producto = await nuevoProducto({ name: `Palta fuerte ${ronda}` });
      const rutas = await Promise.all(Array.from({ length: 5 }, () => subir(producto.id)));
      const respuestas = await Promise.all(rutas.map((ruta) => confirmar(producto.id, ruta)));
      const estados = respuestas.map((r) => r.status).sort((x, y) => x - y);
      expect(estados).toEqual([201, 201, 201, 409, 409]);
      for (const r of respuestas.filter((x) => x.status === 409)) {
        expect(r.body.details.regla).toBe('LIMITE_IMAGENES');
      }
      const filas = await imagenesEnBd(producto.id);
      expect(filas).toHaveLength(3);
      expect(filas.map((f) => f.position)).toEqual([1, 2, 3]);
      expect(filas.filter((f) => f.is_primary)).toHaveLength(1);
      expect(await auditoriaDe(t, 'IMAGEN_SUBIDA', producto.id)).toHaveLength(3);
    }
  });

  it('FR-016 la misma ruta confirmada a la vez dos veces deja una sola imagen', async () => {
    const producto = await nuevoProducto();
    const ruta = await subir(producto.id);
    const [a, b] = await Promise.all([confirmar(producto.id, ruta), confirmar(producto.id, ruta)]);
    expect([a.status, b.status].sort((x, y) => x - y)).toEqual([200, 201]);
    expect(await imagenesEnBd(producto.id)).toHaveLength(1);
  });

  it('FR-017 designar otra imagen como principal deja exactamente una y audita PRODUCTO_ACTUALIZADO; repetirlo no audita', async () => {
    const producto = await nuevoProducto();
    const primera = (await subirYConfirmar(producto.id)).imagen;
    const segunda = (await subirYConfirmar(producto.id)).imagen;
    expect(primera.isPrimary).toBe(true);
    expect(segunda.isPrimary).toBe(false);

    const res = await request(t.http)
      .put(`${base(producto.id)}/images/${segunda.id}/primary`)
      .set(comerciante.auth)
      .expect(200);
    expect(res.body.images.filter((i: { isPrimary: boolean }) => i.isPrimary)).toHaveLength(1);
    expect(res.body.images.find((i: { id: string }) => i.id === segunda.id).isPrimary).toBe(true);
    expect(res.body.primaryImageUrl).toBe(
      res.body.images.find((i: { id: string }) => i.id === segunda.id).url,
    );

    const registros = await auditoriaDe(t, 'PRODUCTO_ACTUALIZADO', producto.id);
    expect(registros).toHaveLength(1);
    expect(registros[0]?.details).toEqual({
      puestoId: puesto.id,
      cambios: { imagenPrincipal: { antes: primera.id, despues: segunda.id } },
    });
    await request(t.http)
      .put(`${base(producto.id)}/images/${segunda.id}/primary`)
      .set(comerciante.auth)
      .expect(200);
    expect(await auditoriaDe(t, 'PRODUCTO_ACTUALIZADO', producto.id)).toHaveLength(1);
    expect((await imagenesEnBd(producto.id)).filter((f) => f.is_primary)).toHaveLength(1);
  });

  it('FR-018 quitar una imagen la desasocia, borra su objeto, audita IMAGEN_QUITADA y, si era la principal, otra pasa a serlo', async () => {
    const producto = await nuevoProducto();
    const a = await subirYConfirmar(producto.id);
    const b = await subirYConfirmar(producto.id);
    const c = await subirYConfirmar(producto.id);

    const res = await request(t.http)
      .delete(`${base(producto.id)}/images/${a.imagen.id}`)
      .set(comerciante.auth)
      .expect(200);
    expect(res.body.images.map((i: { id: string }) => i.id)).toEqual([b.imagen.id, c.imagen.id]);
    expect(res.body.images[0].isPrimary).toBe(true);
    expect(res.body.images.filter((i: { isPrimary: boolean }) => i.isPrimary)).toHaveLength(1);
    expect(almacenDe(t).borrados).toContain(a.ruta);
    expect(await almacenDe(t).info(a.ruta)).toBeNull();
    const [registro] = await auditoriaDe(t, 'IMAGEN_QUITADA', producto.id);
    expect(registro?.details).toEqual({
      puestoId: puesto.id,
      productoId: producto.id,
      ruta: a.ruta,
    });

    // Quitar una que no es la principal no cambia la principal.
    await request(t.http)
      .delete(`${base(producto.id)}/images/${c.imagen.id}`)
      .set(comerciante.auth)
      .expect(200);
    const filas = await imagenesEnBd(producto.id);
    expect(filas.map((f) => [f.id, f.is_primary])).toEqual([[b.imagen.id, true]]);
    // El hueco se reutiliza: la nueva imagen ocupa la posición libre más baja.
    const nueva = await subirYConfirmar(producto.id);
    expect(nueva.imagen.position).toBe(1);
    // Quitar la última deja el producto sin imagen principal.
    for (const f of await imagenesEnBd(producto.id)) {
      await request(t.http)
        .delete(`${base(producto.id)}/images/${f.id}`)
        .set(comerciante.auth)
        .expect(200);
    }
    const vacio = await request(t.http).get(base(producto.id)).set(comerciante.auth).expect(200);
    expect(vacio.body).toMatchObject({ images: [], primaryImageUrl: null });
  });

  it('FR-018 si el almacenamiento falla al borrar el objeto, la imagen se desasocia igual y la respuesta es 200', async () => {
    const producto = await nuevoProducto();
    const { ruta, imagen } = await subirYConfirmar(producto.id);
    almacenDe(t).provocarFallo('borrar');
    const res = await request(t.http)
      .delete(`${base(producto.id)}/images/${imagen.id}`)
      .set(comerciante.auth)
      .expect(200);
    expect(res.body.images).toEqual([]);
    expect(await imagenesEnBd(producto.id)).toHaveLength(0);
    expect(await auditoriaDe(t, 'IMAGEN_QUITADA', producto.id)).toHaveLength(1);
    // El objeto queda huérfano en el almacén (limpieza diferida a la convergencia del 28-nov).
    expect(await almacenDe(t).info(ruta)).not.toBeNull();
  });

  it('FR-023 una imagen de otro producto, o inexistente, responde 404 NO_ENCONTRADO al marcarla principal o quitarla', async () => {
    const uno = await nuevoProducto();
    const dos = await nuevoProducto();
    const deDos = (await subirYConfirmar(dos.id)).imagen;
    for (const id of [deDos.id, randomUUID(), 'no-es-uuid']) {
      const principal = await request(t.http)
        .put(`${base(uno.id)}/images/${id}/primary`)
        .set(comerciante.auth)
        .expect(404);
      const quitar = await request(t.http)
        .delete(`${base(uno.id)}/images/${id}`)
        .set(comerciante.auth)
        .expect(404);
      for (const r of [principal, quitar]) expect(r.body).toMatchObject({ code: 'NO_ENCONTRADO' });
    }
    expect(await imagenesEnBd(dos.id)).toHaveLength(1);
    expect(almacenDe(t).borrados).toEqual([]);
  });

  it('FR-023 un producto de otro puesto o inexistente responde 404 al pedir permiso o confirmar', async () => {
    const otroComerciante = await sesionDe(t, 'COMERCIANTE');
    const otroPuesto = await puestoDe(t, admin, otroComerciante);
    const ajeno = await crearProducto(t, otroComerciante, otroPuesto.id, categoriaId);
    for (const id of [ajeno.id, randomUUID(), 'no-es-uuid']) {
      expect((await permiso(id).expect(404)).body.code).toBe('NO_ENCONTRADO');
      const ruta = `puestos/${puesto.id}/productos/${id}/${randomUUID()}.webp`;
      expect((await confirmar(id, ruta).expect(404)).body.code).toBe('NO_ENCONTRADO');
    }
  });

  it('FR-010 con el puesto no ACTIVO el permiso, la confirmación, la principal y el borrado responden 409 PUESTO_NO_ACTIVO', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const producto = await crearProducto(t, dueno, propio.id, categoriaId);
    // Se prepara una imagen con el puesto activo y se suspende después.
    const propioBase = `${API}/me/stalls/${propio.id}/products/${producto.id}`;
    const permisoPropio = await request(t.http)
      .post(`${propioBase}/images/upload-url`)
      .set(dueno.auth)
      .send({ contentType: 'image/webp', sizeBytes: 100 })
      .expect(200);
    almacenDe(t).simularSubida(permisoPropio.body.path, 'image/webp', 100);
    const imagen = await request(t.http)
      .post(`${propioBase}/images`)
      .set(dueno.auth)
      .send({ path: permisoPropio.body.path })
      .expect(201);

    await request(t.http)
      .put(`${API}/stalls/${propio.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDIDO', reason: 'Reclamo grave de un cliente' })
      .expect(200);
    const regla = { code: 'OPERACION_NO_PERMITIDA', details: { regla: 'PUESTO_NO_ACTIVO' } };
    const peticiones = [
      () =>
        request(t.http)
          .post(`${propioBase}/images/upload-url`)
          .set(dueno.auth)
          .send({ contentType: 'image/webp', sizeBytes: 100 }),
      () =>
        request(t.http)
          .post(`${propioBase}/images`)
          .set(dueno.auth)
          .send({ path: permisoPropio.body.path }),
      () => request(t.http).put(`${propioBase}/images/${imagen.body.id}/primary`).set(dueno.auth),
      () => request(t.http).delete(`${propioBase}/images/${imagen.body.id}`).set(dueno.auth),
    ];
    for (const peticion of peticiones) {
      expect((await peticion().expect(409)).body).toMatchObject(regla);
    }
    expect(await imagenesEnBd(producto.id)).toHaveLength(1);
  });

  it('Principio X si el almacenamiento falla, pedir permiso y confirmar responden 503 y el resto del producto sigue funcionando', async () => {
    const producto = await nuevoProducto();
    const ruta = await subir(producto.id);

    almacenDe(t).provocarFallo('firmar');
    const sinPermiso = await permiso(producto.id).expect(503);
    expect(sinPermiso.body.code).toBe('SERVICIO_NO_DISPONIBLE');
    almacenDe(t).restablecer();
    almacenDe(t).simularSubida(ruta, 'image/webp', 5000);

    almacenDe(t).provocarFallo('info');
    const sinInfo = await confirmar(producto.id, ruta).expect(503);
    expect(sinInfo.body.code).toBe('SERVICIO_NO_DISPONIBLE');
    expect(await imagenesEnBd(producto.id)).toHaveLength(0);
    expect(await auditoriaDe(t, 'IMAGEN_SUBIDA', producto.id)).toHaveLength(0);

    // Con el almacén caído todo lo demás del catálogo sigue funcionando.
    await request(t.http).get(base(producto.id)).set(comerciante.auth).expect(200);
    await request(t.http)
      .patch(base(producto.id))
      .set(comerciante.auth)
      .send({ priceCents: 410 })
      .expect(200);
    await request(t.http)
      .put(`${base(producto.id)}/stock`)
      .set(comerciante.auth)
      .send({ stock: '3.000', reason: 'recuento del día' })
      .expect(200);
    expect(await productoEnBd(t, producto.id)).toMatchObject({ price_cents: 410, stock: '3.000' });
  });
});
