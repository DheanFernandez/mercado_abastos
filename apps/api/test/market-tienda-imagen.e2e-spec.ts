import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { almacenDe, puestoDe } from './setup/catalogo.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, auditoriaDe } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Historia 3, imagen de la tienda (FR-019, FR-021, FR-027) con el mismo flujo de subida que los productos.

describe('imagen de la tienda (H3)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let comerciante: SesionDePrueba;
  let puesto: { id: string; code: string };

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
    comerciante = await sesionDe(t, 'COMERCIANTE');
    puesto = await puestoDe(t, admin, comerciante);
  });

  afterEach(() => {
    almacenDe(t).restablecer();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const tienda = (puestoId = puesto.id) => `${API}/me/stalls/${puestoId}/store`;
  const permiso = (
    cuerpo: Record<string, unknown> = {},
    quien = comerciante,
    puestoId = puesto.id,
  ) =>
    request(t.http)
      .post(`${tienda(puestoId)}/image/upload-url`)
      .set(quien.auth)
      .send({ contentType: 'image/webp', sizeBytes: 4000, ...cuerpo });
  const confirmar = (path: unknown, quien = comerciante, puestoId = puesto.id) =>
    request(t.http)
      .put(`${tienda(puestoId)}/image`)
      .set(quien.auth)
      .send({ path });
  const quitar = (quien = comerciante, puestoId = puesto.id) =>
    request(t.http)
      .delete(`${tienda(puestoId)}/image`)
      .set(quien.auth);
  const imagenEnBd = async (puestoId = puesto.id) =>
    (
      await t.sql<
        { image_path: string | null }[]
      >`select image_path from stores where stall_id = ${puestoId}`
    )[0]?.image_path;

  async function subir(puestoId = puesto.id, quien = comerciante, tipo = 'image/webp') {
    const res = await permiso({ contentType: tipo }, quien, puestoId).expect(200);
    almacenDe(t).simularSubida(res.body.path, tipo, 4000);
    return res.body.path as string;
  }

  it('FR-019 una tienda sin imagen responde imageUrl null', async () => {
    const res = await request(t.http).get(tienda()).set(comerciante.auth).expect(200);
    expect(res.body.imageUrl).toBeNull();
  });

  it('FR-019 el permiso devuelve una ruta bajo el puesto y valida el cuerpo antes que la propiedad (400, no 403)', async () => {
    const res = await permiso().expect(200);
    expect(res.body).toEqual({
      uploadUrl: expect.any(String),
      token: expect.any(String),
      path: expect.stringMatching(new RegExp(`^puestos/${puesto.id}/tienda/[0-9a-f-]{36}\\.webp$`)),
      expiresAt: expect.any(String),
    });
    for (const cuerpo of [
      { contentType: 'image/gif' },
      { sizeBytes: 2_097_153 },
      { sizeBytes: 0 },
    ]) {
      expect((await permiso(cuerpo).expect(400)).body.code).toBe('VALIDACION');
    }
    // Cuerpo inválido sobre un puesto ajeno o inexistente: 400, igual que para uno propio (FR-024).
    const otro = await sesionDe(t, 'COMERCIANTE');
    const respuestas = [
      await permiso({ contentType: 'image/gif' }, otro, puesto.id).expect(400),
      await permiso({ contentType: 'image/gif' }, otro, randomUUID()).expect(400),
    ];
    expect(respuestas[0]!.body).toEqual(respuestas[1]!.body);
  });

  it('FR-019 FR-026 confirmar fija la imagen, la devuelve como imageUrl y audita IMAGEN_SUBIDA con entidad TIENDA', async () => {
    const ruta = await subir();
    const res = await confirmar(ruta).expect(200);
    expect(res.body.imageUrl).toEqual(expect.stringContaining(ruta));
    expect(await imagenEnBd()).toBe(ruta);

    const [registro] = await auditoriaDe(t, 'IMAGEN_SUBIDA', puesto.id);
    expect(registro).toMatchObject({
      actor_id: comerciante.usuario.id,
      entity_type: 'TIENDA',
      result: 'OK',
      details: { puestoId: puesto.id, ruta },
    });
    expect(JSON.stringify(registro?.details)).not.toMatch(/token|upload|sign/i);

    // La ve el comerciante en Mi tienda y en Mi puesto, y el admin en el detalle del puesto.
    expect(
      (await request(t.http).get(tienda()).set(comerciante.auth).expect(200)).body.imageUrl,
    ).toBe(res.body.imageUrl);
    expect(
      (await request(t.http).get(`${API}/me/stalls/${puesto.id}`).set(comerciante.auth).expect(200))
        .body.store.imageUrl,
    ).toBe(res.body.imageUrl);
    expect(
      (await request(t.http).get(`${API}/stalls/${puesto.id}`).set(admin.auth).expect(200)).body
        .store.imageUrl,
    ).toBe(res.body.imageUrl);
  });

  it('FR-019 confirmar la imagen que ya tiene no cambia ni audita nada', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const ruta = await subir(propio.id, dueno);
    await confirmar(ruta, dueno, propio.id).expect(200);
    await confirmar(ruta, dueno, propio.id).expect(200);
    expect(await auditoriaDe(t, 'IMAGEN_SUBIDA', propio.id)).toHaveLength(1);
  });

  it('FR-019 reemplazar la imagen borra el objeto anterior y audita IMAGEN_QUITADA y IMAGEN_SUBIDA', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const primera = await subir(propio.id, dueno);
    await confirmar(primera, dueno, propio.id).expect(200);
    const segunda = await subir(propio.id, dueno, 'image/png');
    const res = await confirmar(segunda, dueno, propio.id).expect(200);

    expect(res.body.imageUrl).toContain(segunda);
    expect(await imagenEnBd(propio.id)).toBe(segunda);
    expect(almacenDe(t).borrados).toContain(primera);
    expect(await almacenDe(t).info(primera)).toBeNull();
    expect(await almacenDe(t).info(segunda)).not.toBeNull();
    expect((await auditoriaDe(t, 'IMAGEN_QUITADA', propio.id)).map((r) => r.details)).toEqual([
      { puestoId: propio.id, ruta: primera },
    ]);
    expect(await auditoriaDe(t, 'IMAGEN_SUBIDA', propio.id)).toHaveLength(2);
  });

  it('FR-019 quitar la imagen la desasocia, borra su objeto y audita IMAGEN_QUITADA; sin imagen responde 200 sin cambios', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const ruta = await subir(propio.id, dueno);
    await confirmar(ruta, dueno, propio.id).expect(200);
    const res = await quitar(dueno, propio.id).expect(200);
    expect(res.body.imageUrl).toBeNull();
    expect(await imagenEnBd(propio.id)).toBeNull();
    expect(almacenDe(t).borrados).toContain(ruta);
    expect(await auditoriaDe(t, 'IMAGEN_QUITADA', propio.id)).toHaveLength(1);
    await quitar(dueno, propio.id).expect(200);
    expect(await auditoriaDe(t, 'IMAGEN_QUITADA', propio.id)).toHaveLength(1);
  });

  it('RB-01 FR-016 una ruta de otro puesto, de un producto o mal formada responde 400 y no cambia la tienda', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const otro = await sesionDe(t, 'COMERCIANTE');
    const ajeno = await puestoDe(t, admin, otro);
    const rutaAjena = `puestos/${ajeno.id}/tienda/${randomUUID()}.webp`;
    const rutaDeProducto = `puestos/${propio.id}/productos/${randomUUID()}/${randomUUID()}.webp`;
    almacenDe(t).simularSubida(rutaAjena, 'image/webp', 100);
    almacenDe(t).simularSubida(rutaDeProducto, 'image/webp', 100);
    for (const ruta of [
      rutaAjena,
      rutaDeProducto,
      `puestos/${propio.id}/tienda/../${randomUUID()}.webp`,
      `puestos/${propio.id}/tienda/${randomUUID()}.webp?token=x`,
      `puestos/${propio.id}/tienda/${randomUUID()}.gif`,
      '',
    ]) {
      const res = await confirmar(ruta, dueno, propio.id).expect(400);
      expect(res.body.details.campos[0]).toMatchObject({ campo: 'path' });
    }
    expect(await imagenEnBd(propio.id)).toBeNull();
    expect(await imagenEnBd(ajeno.id)).toBeNull();
    expect(almacenDe(t).borrados).toEqual([]);
    expect(await almacenDe(t).info(rutaAjena)).not.toBeNull();
  });

  it('FR-016 un objeto inexistente o de tipo o tamaño real inválido responde 400 (y se borra si es inválido)', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const sinSubir = await permiso({}, dueno, propio.id).expect(200);
    await confirmar(sinSubir.body.path, dueno, propio.id).expect(400);
    for (const [tipo, bytes] of [
      ['image/gif', 100],
      ['image/webp', 2_097_153],
    ] as const) {
      const res = await permiso({}, dueno, propio.id).expect(200);
      almacenDe(t).simularSubida(res.body.path, tipo, bytes);
      await confirmar(res.body.path, dueno, propio.id).expect(400);
      expect(await almacenDe(t).info(res.body.path)).toBeNull();
    }
    expect(await imagenEnBd(propio.id)).toBeNull();
  });

  it('FR-021 con el puesto SUSPENDIDO la imagen de la tienda es de solo lectura (409 PUESTO_SUSPENDIDO); con el puesto INACTIVO se edita', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const ruta = await subir(propio.id, dueno);
    await confirmar(ruta, dueno, propio.id).expect(200);

    await request(t.http)
      .put(`${API}/stalls/${propio.id}/status`)
      .set(admin.auth)
      .send({ status: 'SUSPENDIDO', reason: 'Reclamo grave de un cliente' })
      .expect(200);
    const nueva = `puestos/${propio.id}/tienda/${randomUUID()}.webp`;
    almacenDe(t).simularSubida(nueva, 'image/webp', 100);
    const peticiones = [
      () => permiso({}, dueno, propio.id),
      () => confirmar(nueva, dueno, propio.id),
      () => quitar(dueno, propio.id),
    ];
    for (const peticion of peticiones) {
      const res = await peticion().expect(409);
      expect(res.body).toMatchObject({
        code: 'OPERACION_NO_PERMITIDA',
        details: { regla: 'PUESTO_SUSPENDIDO' },
      });
    }
    expect(await imagenEnBd(propio.id)).toBe(ruta);

    // Con el puesto INACTIVO (sin pasar por SUSPENDIDO) la tienda sí se edita.
    const inactivo = await puestoDe(t, admin, dueno, 'INACTIVO');
    const rutaInactivo = await subir(inactivo.id, dueno);
    await confirmar(rutaInactivo, dueno, inactivo.id).expect(200);
    expect(await imagenEnBd(inactivo.id)).toBe(rutaInactivo);
  });

  it('FR-018 si el almacén falla al borrar la imagen anterior, la nueva se registra igual; si falla al firmar o consultar responde 503', async () => {
    const dueno = await sesionDe(t, 'COMERCIANTE');
    const propio = await puestoDe(t, admin, dueno);
    const primera = await subir(propio.id, dueno);
    await confirmar(primera, dueno, propio.id).expect(200);
    const segunda = await subir(propio.id, dueno);
    almacenDe(t).provocarFallo('borrar');
    await confirmar(segunda, dueno, propio.id).expect(200);
    expect(await imagenEnBd(propio.id)).toBe(segunda);
    almacenDe(t).restablecer();

    almacenDe(t).provocarFallo('firmar');
    expect((await permiso({}, dueno, propio.id).expect(503)).body.code).toBe(
      'SERVICIO_NO_DISPONIBLE',
    );
    almacenDe(t).restablecer();
    const tercera = await subir(propio.id, dueno);
    almacenDe(t).provocarFallo('info');
    expect((await confirmar(tercera, dueno, propio.id).expect(503)).body.code).toBe(
      'SERVICIO_NO_DISPONIBLE',
    );
    expect(await imagenEnBd(propio.id)).toBe(segunda);
  });

  it('FR-025 solo el COMERCIANTE usa las rutas de imagen de tienda: ADMIN, CLIENTE y REPARTIDOR reciben 403 sin efecto', async () => {
    const cliente = await sesionDe(t, 'CLIENTE');
    const repartidor = await sesionDe(t, 'REPARTIDOR');
    for (const quien of [admin, cliente, repartidor]) {
      for (const peticion of [
        () => permiso({}, quien),
        () => confirmar(`puestos/${puesto.id}/tienda/${randomUUID()}.webp`, quien),
        () => quitar(quien),
      ]) {
        expect((await peticion().expect(403)).body).toMatchObject({ code: 'ACCESO_DENEGADO' });
      }
    }
  });
});
