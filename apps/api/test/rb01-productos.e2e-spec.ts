import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { almacenDe, crearCategoria, cuerpoProducto, puestoDe } from './setup/catalogo.js';
import { huellaDelSistema, sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// RB-01 / SC-001 / FR-022 a FR-025 aplicados a las 13 operaciones de comerciante de la spec 003
// (productos, imágenes de producto, imagen de tienda y stock). Un puesto ajeno, uno inexistente, uno que
// le acaban de quitar y un id que no es UUID responden el MISMO 403. Un producto ajeno y uno inexistente
// bajo un puesto propio responden el mismo 404. El 400 de cuerpo precede al 403.

const VOLATILES = new Set(['date', 'x-request-id']);

/** Cabeceras que cambian en cada respuesta por motivos ajenos al contenido. */
function cabecerasEstables(res: Response): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(res.headers).filter(([nombre]) => !VOLATILES.has(nombre.toLowerCase())),
  );
}

/** Todo lo observable de una respuesta salvo lo volátil: estado, cuerpo y cabeceras. */
const observable = (res: Response) => ({
  status: res.status,
  text: res.text,
  headers: cabecerasEstables(res),
});

interface Ids {
  puesto: string;
  producto: string;
  imagen: string;
}

interface Operacion {
  nombre: string;
  metodo: 'get' | 'post' | 'put' | 'patch' | 'delete';
  ruta: (ids: Ids) => string;
  cuerpo?: (ids: Ids) => Record<string, unknown>;
}

describe('RB-01 aislamiento de productos, imágenes y stock (H5)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let a: SesionDePrueba;
  let b: SesionDePrueba;
  let categoriaId: string;
  let propioDeA: { id: string; code: string };
  let deB: { id: string; code: string };
  let quitadoA: { id: string; code: string };
  // Recursos reales de cada puesto.
  const de: Record<'A' | 'B' | 'Quitado', Ids> = {} as never;
  // Datos del puesto y los productos de B que nunca deben llegar a A ni a los logs.
  const SECRETOS: string[] = [];

  const ruta = (ids: Ids, sufijo = '') =>
    `${API}/me/stalls/${ids.puesto}/products/${ids.producto}${sufijo}`;
  const rutaTienda = (ids: Ids, sufijo = '') => `${API}/me/stalls/${ids.puesto}/store${sufijo}`;
  const rutaImagenNueva = (ids: Ids) =>
    `puestos/${ids.puesto}/productos/${ids.producto}/${randomUUID()}.webp`;

  /** Las 13 operaciones de comerciante de la 003. */
  const OPERACIONES: Operacion[] = [
    {
      nombre: 'listarProductos',
      metodo: 'get',
      ruta: (i) => `${API}/me/stalls/${i.puesto}/products`,
    },
    {
      nombre: 'crearProducto',
      metodo: 'post',
      ruta: (i) => `${API}/me/stalls/${i.puesto}/products`,
      cuerpo: () => cuerpoProducto(categoriaId, { name: 'Producto tomado por A' }),
    },
    { nombre: 'verProducto', metodo: 'get', ruta: (i) => ruta(i) },
    {
      nombre: 'editarProducto',
      metodo: 'patch',
      ruta: (i) => ruta(i),
      cuerpo: () => ({ priceCents: 999 }),
    },
    {
      nombre: 'cambiarEstadoProducto',
      metodo: 'put',
      ruta: (i) => ruta(i, '/status'),
      cuerpo: () => ({ status: 'INACTIVO' }),
    },
    {
      nombre: 'ajustarStock',
      metodo: 'put',
      ruta: (i) => ruta(i, '/stock'),
      cuerpo: () => ({ stock: '1.000', reason: 'intento de A' }),
    },
    {
      nombre: 'permisoSubidaImagenProducto',
      metodo: 'post',
      ruta: (i) => ruta(i, '/images/upload-url'),
      cuerpo: () => ({ contentType: 'image/webp', sizeBytes: 100 }),
    },
    {
      nombre: 'confirmarImagenProducto',
      metodo: 'post',
      ruta: (i) => ruta(i, '/images'),
      cuerpo: (i) => ({ path: rutaImagenNueva(i) }),
    },
    {
      nombre: 'marcarImagenPrincipal',
      metodo: 'put',
      ruta: (i) => ruta(i, `/images/${i.imagen}/primary`),
    },
    {
      nombre: 'quitarImagenProducto',
      metodo: 'delete',
      ruta: (i) => ruta(i, `/images/${i.imagen}`),
    },
    {
      nombre: 'permisoSubidaImagenTienda',
      metodo: 'post',
      ruta: (i) => rutaTienda(i, '/image/upload-url'),
      cuerpo: () => ({ contentType: 'image/webp', sizeBytes: 100 }),
    },
    {
      nombre: 'confirmarImagenTienda',
      metodo: 'put',
      ruta: (i) => rutaTienda(i, '/image'),
      cuerpo: (i) => ({ path: `puestos/${i.puesto}/tienda/${randomUUID()}.webp` }),
    },
    { nombre: 'quitarImagenTienda', metodo: 'delete', ruta: (i) => rutaTienda(i, '/image') },
  ];

  beforeAll(async () => {
    t = await crearAppPrueba({ capturarLogs: true });
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
    [a, b] = [await sesionDe(t, 'COMERCIANTE'), await sesionDe(t, 'COMERCIANTE')];
    categoriaId = (await crearCategoria(t, admin, 'Frutas')).id;
    propioDeA = await puestoDe(t, admin, a);
    deB = await puestoDe(t, admin, b);
    quitadoA = await puestoDe(t, admin, a);

    /** Un producto con una imagen y la imagen de la tienda, creados por el dueño del puesto. */
    async function sembrar(dueno: SesionDePrueba, puesto: { id: string }, nombre: string) {
      const producto = (
        await request(t.http)
          .post(`${API}/me/stalls/${puesto.id}/products`)
          .set(dueno.auth)
          .send(cuerpoProducto(categoriaId, { name: nombre }))
          .expect(201)
      ).body;
      const permiso = (
        await request(t.http)
          .post(`${API}/me/stalls/${puesto.id}/products/${producto.id}/images/upload-url`)
          .set(dueno.auth)
          .send({ contentType: 'image/webp', sizeBytes: 100 })
          .expect(200)
      ).body;
      almacenDe(t).simularSubida(permiso.path, 'image/webp', 100);
      const imagen = (
        await request(t.http)
          .post(`${API}/me/stalls/${puesto.id}/products/${producto.id}/images`)
          .set(dueno.auth)
          .send({ path: permiso.path })
          .expect(201)
      ).body;
      const permisoTienda = (
        await request(t.http)
          .post(`${API}/me/stalls/${puesto.id}/store/image/upload-url`)
          .set(dueno.auth)
          .send({ contentType: 'image/webp', sizeBytes: 100 })
          .expect(200)
      ).body;
      almacenDe(t).simularSubida(permisoTienda.path, 'image/webp', 100);
      await request(t.http)
        .put(`${API}/me/stalls/${puesto.id}/store/image`)
        .set(dueno.auth)
        .send({ path: permisoTienda.path })
        .expect(200);
      return { puesto: puesto.id, producto: producto.id as string, imagen: imagen.id as string };
    }

    de.A = await sembrar(a, propioDeA, 'Plátano de A');
    de.B = await sembrar(b, deB, 'Mango Secreto de B');
    de.Quitado = await sembrar(a, quitadoA, 'Papaya del puesto quitado');
    SECRETOS.push(deB.code, 'Mango Secreto de B', b.usuario.email, b.usuario.id);

    // Al puesto que A tenía se le quita el comerciante: desde ahora, para A es ajeno.
    await request(t.http)
      .put(`${API}/stalls/${quitadoA.id}/merchant`)
      .set(admin.auth)
      .send({ merchantId: null, reason: 'Deja este puesto' })
      .expect(200);
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const lanzar = (op: Operacion, ids: Ids, quien = a) => {
    const req = request(t.http)[op.metodo](op.ruta(ids)).set(quien.auth);
    return op.cuerpo ? req.send(op.cuerpo(ids)) : req;
  };

  /** Los cuatro casos de "puesto que no es de A", cada uno con ids de recursos reales o inventados. */
  const casosAjenos = (): Record<string, Ids> => ({
    ajeno: de.B,
    inexistente: { puesto: randomUUID(), producto: randomUUID(), imagen: randomUUID() },
    recienQuitado: de.Quitado,
    idNoUuid: { puesto: 'no-es-un-uuid', producto: 'no-es-un-uuid', imagen: 'no-es-un-uuid' },
  });

  it('RB-01 SC-001 las 13 operaciones: los 403 de "ajeno", "inexistente", "recién quitado" y "no UUID" son idénticos byte a byte al 403 por rol (estado, cuerpo y cabeceras), sin details y sin cambiar nada', async () => {
    expect(OPERACIONES).toHaveLength(13);
    // Referencia: el 403 del guard de roles (un comerciante en una ruta de admin).
    const porRol = await request(t.http).get(`${API}/stalls`).set(a.auth).expect(403);
    const firmadasAntes = almacenDe(t).firmadas.size;

    for (const op of OPERACIONES) {
      const antes = await huellaDelSistema(t);
      for (const [caso, ids] of Object.entries(casosAjenos())) {
        const res = await lanzar(op, ids);
        const nombre = `${op.nombre} ${caso}`;
        expect(res.status, nombre).toBe(403);
        expect(res.text, nombre).toBe(porRol.text);
        expect(JSON.parse(res.text), nombre).toEqual({
          statusCode: 403,
          code: 'ACCESO_DENEGADO',
          message: 'No tienes permiso para realizar esta acción.',
        });
        expect(cabecerasEstables(res), nombre).toEqual(cabecerasEstables(porRol));
        for (const secreto of SECRETOS) expect(res.text, nombre).not.toContain(secreto);
      }
      expect(await huellaDelSistema(t), op.nombre).toBe(antes);
    }
    // Ninguna petición rechazada firmó una subida ni borró un objeto.
    expect(almacenDe(t).firmadas.size).toBe(firmadasAntes);
    expect(almacenDe(t).borrados).toEqual([]);
    // Los datos de B siguen intactos.
    const [productoB] =
      await t.sql`select name, price_cents, stock, status from products where id = ${de.B.producto}`;
    expect(productoB).toEqual({
      name: 'Mango Secreto de B',
      price_cents: 350,
      stock: '10.000',
      status: 'ACTIVO',
    });
  });

  it('RB-01 FR-026 cada intento se audita como ACCESO_DENEGADO con actor A, entidad PUESTO, causa PUESTO_AJENO y sin datos del puesto ajeno', async () => {
    for (const op of OPERACIONES) {
      for (const [caso, ids] of Object.entries(casosAjenos())) {
        const res = await lanzar(op, ids).expect(403);
        const filas = await t.sql<
          {
            actor_id: string;
            actor_role: string;
            entity_type: string;
            entity_id: string;
            result: string;
            details: Record<string, unknown>;
          }[]
        >`
          select actor_id, actor_role, entity_type, entity_id, result, details
          from audit_log
          where action = 'ACCESO_DENEGADO' and request_id = ${res.headers['x-request-id']}`;
        const nombre = `${op.nombre} ${caso}`;
        expect(filas, nombre).toHaveLength(1);
        expect(filas[0], nombre).toMatchObject({
          actor_id: a.usuario.id,
          actor_role: 'COMERCIANTE',
          entity_type: 'PUESTO',
          result: 'RECHAZADO',
          details: {
            metodo: op.metodo.toUpperCase(),
            ruta: op.ruta(ids).slice(0, 256),
            causa: 'PUESTO_AJENO',
          },
        });
        expect(filas[0]!.entity_id, nombre).toBe(caso === 'idNoUuid' ? 'ID_NO_VALIDO' : ids.puesto);
        // Nada del puesto ni de los productos de B más allá de lo que A mismo escribió en la URL.
        const texto = JSON.stringify(filas);
        for (const secreto of SECRETOS.filter((s) => s !== deB.code)) {
          expect(texto, nombre).not.toContain(secreto);
        }
        expect(texto, nombre).not.toMatch(/token|uploadUrl|sign/i);
      }
    }
  });

  it('RB-01 FR-024 un cuerpo inválido responde el mismo 400 (estado, cuerpo y cabeceras) para un puesto propio, ajeno, inexistente o recién quitado, y no se audita como ACCESO_DENEGADO', async () => {
    const invalidos: [string, Operacion, Record<string, unknown>][] = [
      ['crearProducto', OPERACIONES[1]!, { name: 'A', priceCents: 3.5, saleMode: 'POR_CAJA' }],
      ['editarProducto', OPERACIONES[3]!, { priceCents: 0 }],
      ['cambiarEstadoProducto', OPERACIONES[4]!, { status: 'BORRADO' }],
      ['ajustarStock', OPERACIONES[5]!, { stock: '-1', reason: 'x' }],
      ['permisoSubidaImagenProducto', OPERACIONES[6]!, { contentType: 'image/gif', sizeBytes: 5 }],
      ['confirmarImagenProducto', OPERACIONES[7]!, { path: 'x'.repeat(300) }],
      ['permisoSubidaImagenTienda', OPERACIONES[10]!, { contentType: 'image/gif' }],
      ['confirmarImagenTienda', OPERACIONES[11]!, {}],
    ];
    const denegadosAntes =
      await t.sql`select count(*)::int as n from audit_log where action = 'ACCESO_DENEGADO'`;

    for (const [nombre, op, cuerpo] of invalidos) {
      const respuestas: Record<string, ReturnType<typeof observable>> = {};
      const casos = { propio: de.A, ...casosAjenos() };
      for (const [caso, ids] of Object.entries(casos)) {
        // En la ruta de un id que no es UUID el puesto no llega a leerse: solo importa el cuerpo.
        const res = await request(t.http)[op.metodo](op.ruta(ids)).set(a.auth).send(cuerpo);
        expect(res.status, `${nombre} ${caso}`).toBe(400);
        expect(JSON.parse(res.text).code, `${nombre} ${caso}`).toBe('VALIDACION');
        respuestas[caso] = observable(res);
      }
      for (const [caso, obs] of Object.entries(respuestas)) {
        expect(obs, `${nombre} ${caso}`).toEqual(respuestas.propio);
      }
    }
    // El filtro inválido del listado también es 400 antes que 403.
    for (const ids of [de.A, de.B, casosAjenos().inexistente]) {
      const res = await request(t.http)
        .get(`${API}/me/stalls/${ids.puesto}/products?status=XX`)
        .set(a.auth)
        .expect(400);
      expect(res.body.code).toBe('VALIDACION');
    }
    const denegadosDespues =
      await t.sql`select count(*)::int as n from audit_log where action = 'ACCESO_DENEGADO'`;
    expect(denegadosDespues[0]?.n).toBe(denegadosAntes[0]?.n);
  });

  it('RB-01 FR-023 bajo un puesto propio, un producto de B y uno inexistente responden EXACTAMENTE lo mismo (404 NO_ENCONTRADO: estado, cuerpo y cabeceras), sin datos del producto ajeno', async () => {
    const delProducto = OPERACIONES.filter((op) =>
      [
        'verProducto',
        'editarProducto',
        'cambiarEstadoProducto',
        'ajustarStock',
        'permisoSubidaImagenProducto',
        'confirmarImagenProducto',
        'marcarImagenPrincipal',
        'quitarImagenProducto',
      ].includes(op.nombre),
    );
    expect(delProducto).toHaveLength(8);
    const huella = await huellaDelSistema(t);

    for (const op of delProducto) {
      // Mismo puesto propio; solo cambia el producto (y su imagen): el de B, uno inexistente, un no UUID,
      // y la imagen de un producto de otro puesto bajo mi propio producto.
      const casos: Record<string, Ids> = {
        deB: { puesto: de.A.puesto, producto: de.B.producto, imagen: de.B.imagen },
        inexistente: { puesto: de.A.puesto, producto: randomUUID(), imagen: randomUUID() },
        noUuid: { puesto: de.A.puesto, producto: 'no-es-un-uuid', imagen: 'no-es-un-uuid' },
      };
      // Las imágenes ajenas bajo mi propio producto: mismo 404 que una inexistente.
      if (op.nombre === 'marcarImagenPrincipal' || op.nombre === 'quitarImagenProducto') {
        casos.imagenDeOtro = { puesto: de.A.puesto, producto: de.A.producto, imagen: de.B.imagen };
        casos.imagenInexistente = {
          puesto: de.A.puesto,
          producto: de.A.producto,
          imagen: randomUUID(),
        };
      }
      const respuestas: Record<string, ReturnType<typeof observable>> = {};
      for (const [caso, ids] of Object.entries(casos)) {
        const res = await lanzar(op, ids);
        expect(res.status, `${op.nombre} ${caso}`).toBe(404);
        const cuerpo = JSON.parse(res.text);
        expect(cuerpo, `${op.nombre} ${caso}`).toMatchObject({
          statusCode: 404,
          code: 'NO_ENCONTRADO',
        });
        expect(cuerpo, `${op.nombre} ${caso}`).not.toHaveProperty('details');
        for (const secreto of SECRETOS) expect(res.text).not.toContain(secreto);
        respuestas[caso] = observable(res);
      }
      // Producto ajeno e inexistente: respuestas idénticas. Imagen ajena e inexistente: idénticas.
      expect(respuestas.deB, op.nombre).toEqual(respuestas.inexistente);
      expect(respuestas.noUuid, op.nombre).toEqual(respuestas.inexistente);
      if (respuestas.imagenDeOtro) {
        expect(respuestas.imagenDeOtro, op.nombre).toEqual(respuestas.imagenInexistente);
      }
    }
    // 404 no es un acceso denegado: no se audita ACCESO_DENEGADO por ellos y no cambió nada.
    expect(await huellaDelSistema(t)).toBe(huella);
  });

  it('RB-01 los logs de la API no contienen ningún dato del puesto ni de los productos ajenos', () => {
    const todo = t.logs.join('\n');
    for (const secreto of SECRETOS) expect(todo).not.toContain(secreto);
  });

  it('RB-01 su propio puesto sí: A lista, ve, edita, ajusta el stock y gestiona imágenes en el suyo', async () => {
    const lista = await request(t.http)
      .get(`${API}/me/stalls/${de.A.puesto}/products`)
      .set(a.auth)
      .expect(200);
    expect(lista.body.map((p: { id: string }) => p.id)).toEqual([de.A.producto]);
    for (const secreto of SECRETOS) expect(lista.text).not.toContain(secreto);
    await request(t.http).get(ruta(de.A)).set(a.auth).expect(200);
    await request(t.http).patch(ruta(de.A)).set(a.auth).send({ priceCents: 420 }).expect(200);
    await request(t.http)
      .put(ruta(de.A, '/stock'))
      .set(a.auth)
      .send({ stock: '7.500', reason: 'recuento propio' })
      .expect(200);
    await request(t.http)
      .put(ruta(de.A, `/images/${de.A.imagen}/primary`))
      .set(a.auth)
      .expect(200);
    await request(t.http)
      .post(ruta(de.A, '/images/upload-url'))
      .set(a.auth)
      .send({ contentType: 'image/webp', sizeBytes: 100 })
      .expect(200);
  });

  it('RB-01 el puesto que se le quitó a A no es suyo ni con su sesión aún vigente: 403 en la siguiente petición, y los datos del puesto siguen intactos', async () => {
    const res = await request(t.http)
      .get(`${API}/me/stalls/${de.Quitado.puesto}/products`)
      .set(a.auth)
      .expect(403);
    expect(res.body.code).toBe('ACCESO_DENEGADO');
    const [fila] =
      await t.sql`select count(*)::int as n from products where stall_id = ${de.Quitado.puesto}`;
    expect(fila?.n).toBe(1);
  });

  it('Research R2 una cuenta de comerciante suspendida o pendiente no tiene sesión válida: sus peticiones no llegan a los productos', async () => {
    // Las cuentas se crean antes de medir: la huella incluye `users`.
    const cuentas = [
      await sesionDe(t, 'COMERCIANTE', { estado: 'SUSPENDIDA' }),
      await sesionDe(t, 'COMERCIANTE', { estado: 'PENDIENTE_ACTIVACION' }),
    ];
    const huella = await huellaDelSistema(t);
    for (const sinCuenta of cuentas) {
      for (const op of OPERACIONES) {
        const res = await lanzar(op, de.A, sinCuenta);
        expect([401, 403], `${sinCuenta.usuario.estado} ${op.nombre}`).toContain(res.status);
        expect(res.text).not.toContain('Plátano de A');
      }
    }
    expect(await huellaDelSistema(t)).toBe(huella);
  });
});
