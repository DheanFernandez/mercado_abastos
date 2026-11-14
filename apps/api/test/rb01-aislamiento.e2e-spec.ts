import { randomUUID } from 'node:crypto';
import request, { type Response } from 'supertest';
import { AUDIT_RECORDER } from '../src/modules/audit/application/audit-recorder.port.js';
import { huellaDelSistema, sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API, crearPuesto, crearSector, type PuestoCreado } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// RB-01 / SC-001 / FR-025 a FR-027 (historia 4): un comerciante solo ve y modifica sus puestos y
// tiendas. Un puesto ajeno, uno inexistente y uno que le acaban de quitar responden el mismo 403.

const DIAS = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO'];
const CERRADO = DIAS.map((day) => ({ day, closed: true }));

// Las 4 operaciones con id de /me/stalls/{id}… (el listado se prueba aparte).
const OPERACIONES = [
  { metodo: 'get', sufijo: '' },
  { metodo: 'get', sufijo: '/store' },
  {
    metodo: 'put',
    sufijo: '/store',
    cuerpo: { name: 'Tienda tomada por A', description: 'Intento de A', hours: CERRADO },
  },
  { metodo: 'put', sufijo: '/store/open', cuerpo: { isOpen: false } },
] as const;

/** Cabeceras que cambian en cada respuesta por motivos ajenos al contenido. */
const VOLATILES = new Set(['date', 'x-request-id']);

function cabecerasEstables(res: Response): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(res.headers).filter(([nombre]) => !VOLATILES.has(nombre.toLowerCase())),
  );
}

describe('RB-01 aislamiento entre comerciantes (H4)', () => {
  let t: AppPrueba;
  let admin: SesionDePrueba;
  let a: SesionDePrueba;
  let b: SesionDePrueba;
  let propioDeA: PuestoCreado;
  let deB: PuestoCreado;
  let quitadoA: PuestoCreado;
  // Datos del puesto y la tienda de B que nunca deben llegar a A ni a los logs.
  const SECRETOS: string[] = [];

  beforeAll(async () => {
    t = await crearAppPrueba({ capturarLogs: true });
    await t.limpiar();
    admin = await sesionDe(t, 'ADMIN');
    [a, b] = [await sesionDe(t, 'COMERCIANTE'), await sesionDe(t, 'COMERCIANTE')];
    // B está en un sector propio: el nombre del sector de A sí puede verlo A.
    const sectorA = await crearSector(t, admin, 'Sector general');
    const sectorB = await crearSector(t, admin, 'Sector reservado de B');

    const asociarYActivar = async (puesto: PuestoCreado, comerciante: SesionDePrueba) => {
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
    };

    propioDeA = await crearPuesto(t, admin, { sectorId: sectorA.id, code: 'A-PROPIO' });
    deB = await crearPuesto(t, admin, { sectorId: sectorB.id, code: 'B-SECRETO', number: 'B77' });
    quitadoA = await crearPuesto(t, admin, { sectorId: sectorA.id, code: 'A-QUITADO' });
    await asociarYActivar(propioDeA, a);
    await asociarYActivar(deB, b);
    await asociarYActivar(quitadoA, a);

    // B personaliza y abre su tienda.
    await request(t.http)
      .put(`${API}/me/stalls/${deB.id}/store`)
      .set(b.auth)
      .send({ name: 'Carnes Secretas de B', description: 'Proveedor exclusivo', hours: CERRADO })
      .expect(200);
    await request(t.http)
      .put(`${API}/me/stalls/${deB.id}/store/open`)
      .set(b.auth)
      .send({ isOpen: true })
      .expect(200);
    SECRETOS.push(
      deB.code,
      'B77',
      'Carnes Secretas de B',
      'Proveedor exclusivo',
      'Sector reservado de B',
      b.usuario.email,
      b.usuario.id,
    );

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

  const peticion = (id: string, op: (typeof OPERACIONES)[number]) => {
    const req = request(t.http)[op.metodo](`${API}/me/stalls/${id}${op.sufijo}`).set(a.auth);
    return 'cuerpo' in op ? req.send(op.cuerpo) : req;
  };

  it('RB-01 SC-001 en las 4 operaciones, los 403 de "ajeno", "inexistente" y "recién quitado" son idénticos byte a byte, sin details y con las mismas cabeceras, y no cambian nada', async () => {
    // Referencia: el 403 del guard de roles (un comerciante en una ruta de admin).
    const porRol = await request(t.http).get(`${API}/stalls`).set(a.auth).expect(403);

    for (const op of OPERACIONES) {
      const antes = await huellaDelSistema(t);
      const casos = {
        ajeno: await peticion(deB.id, op),
        inexistente: await peticion(randomUUID(), op),
        recienQuitado: await peticion(quitadoA.id, op),
        idNoUuid: await peticion('no-es-un-uuid', op),
      };
      const nombre = `${op.metodo.toUpperCase()} /me/stalls/{id}${op.sufijo}`;

      for (const [caso, res] of Object.entries(casos)) {
        expect(res.status, `${nombre} ${caso}`).toBe(403);
        // Byte a byte igual al 403 por rol, y por tanto igual entre los casos.
        expect(res.text, `${nombre} ${caso}`).toBe(porRol.text);
        expect(JSON.parse(res.text), `${nombre} ${caso}`).toEqual({
          statusCode: 403,
          code: 'ACCESO_DENEGADO',
          message: 'No tienes permiso para realizar esta acción.',
        });
        expect(cabecerasEstables(res), `${nombre} ${caso}`).toEqual(cabecerasEstables(porRol));
        for (const secreto of SECRETOS) expect(res.text).not.toContain(secreto);
      }
      // Ninguna de las peticiones cambió nada (el puesto y la tienda de B incluidos).
      expect(await huellaDelSistema(t), nombre).toBe(antes);
    }

    const [tiendaB] = await t.sql`select name, is_open from stores where stall_id = ${deB.id}`;
    expect(tiendaB).toEqual({ name: 'Carnes Secretas de B', is_open: true });
  });

  it('RB-01 FR-026 cada intento se audita como ACCESO_DENEGADO con actor A, entidad PUESTO, el id pedido y causa PUESTO_AJENO, sin datos del puesto ajeno', async () => {
    for (const op of OPERACIONES) {
      for (const id of [deB.id, randomUUID(), quitadoA.id]) {
        const res = await peticion(id, op).expect(403);
        const filas = await t.sql<
          {
            actor_id: string;
            actor_role: string;
            entity_type: string;
            entity_id: string;
            result: string;
            details: unknown;
          }[]
        >`
          select actor_id, actor_role, entity_type, entity_id, result, details
          from audit_log
          where action = 'ACCESO_DENEGADO' and request_id = ${res.headers['x-request-id']}`;
        const ruta = `${API}/me/stalls/${id}${op.sufijo}`;
        expect(filas, ruta).toEqual([
          {
            actor_id: a.usuario.id,
            actor_role: 'COMERCIANTE',
            entity_type: 'PUESTO',
            entity_id: id,
            result: 'RECHAZADO',
            details: { metodo: op.metodo.toUpperCase(), ruta, causa: 'PUESTO_AJENO' },
          },
        ]);
        for (const secreto of SECRETOS.filter((s) => s !== deB.id)) {
          expect(JSON.stringify(filas)).not.toContain(secreto);
        }
      }
    }
  });

  it('RB-01 FR-026 un id que no es UUID (corto, de 5.000 caracteres, %20 o %00) deja exactamente un registro con ID_NO_VALIDO, idPedido recortado a 64 y ruta recortada a 256', async () => {
    // Segmento tal como va en la URL → id que recibe la API ya decodificado y saneado.
    const CASOS = [
      { segmento: 'no-es-un-uuid', idPedido: 'no-es-un-uuid' },
      { segmento: 'x'.repeat(5000), idPedido: 'x'.repeat(64) },
      { segmento: '%20', idPedido: ' ' },
      // \u0000 no cabe en jsonb: se guarda como "?" en vez de hacer fallar el INSERT.
      { segmento: '%00', idPedido: '?' },
    ];
    for (const op of OPERACIONES) {
      for (const { segmento, idPedido } of CASOS) {
        const res = await peticion(segmento, op).expect(403);
        const ruta = `${API}/me/stalls/${segmento}${op.sufijo}`;
        const filas = await t.sql<
          { actor_id: string; entity_type: string; entity_id: string; details: unknown }[]
        >`
          select actor_id, entity_type, entity_id, details
          from audit_log
          where action = 'ACCESO_DENEGADO' and request_id = ${res.headers['x-request-id']}`;
        const nombre = `${op.metodo.toUpperCase()} ${ruta.slice(0, 60)}`;
        expect(filas, nombre).toEqual([
          {
            actor_id: a.usuario.id,
            entity_type: 'PUESTO',
            entity_id: 'ID_NO_VALIDO',
            details: {
              metodo: op.metodo.toUpperCase(),
              ruta: ruta.slice(0, 256),
              causa: 'PUESTO_AJENO',
              idPedido,
            },
          },
        ]);
      }
    }
  });

  it('RB-01 los logs de la API no contienen ningún dato del puesto ni de la tienda ajenos', () => {
    // Los logs se capturan desde el arranque de esta app, incluidos todos los intentos anteriores.
    const todo = t.logs.join('\n');
    for (const secreto of SECRETOS) expect(todo).not.toContain(secreto);
  });

  it('RB-01 FR-025 el listado de A solo trae su puesto; el puesto de B y el recién quitado no aparecen', async () => {
    const res = await request(t.http).get(`${API}/me/stalls`).set(a.auth).expect(200);
    expect(res.body.map((p: { id: string }) => p.id)).toEqual([propioDeA.id]);
    for (const secreto of SECRETOS) expect(res.text).not.toContain(secreto);
  });

  it('RB-01 su propio puesto sí: A ve y edita el suyo', async () => {
    await request(t.http).get(`${API}/me/stalls/${propioDeA.id}`).set(a.auth).expect(200);
    await request(t.http)
      .put(`${API}/me/stalls/${propioDeA.id}/store`)
      .set(a.auth)
      .send({ name: 'Tienda de A', description: null, hours: CERRADO })
      .expect(200);
  });

  it('RB-01 FR-024 el admin ve el puesto y la tienda de B completos', async () => {
    const res = await request(t.http).get(`${API}/stalls/${deB.id}`).set(admin.auth).expect(200);
    expect(res.body).toMatchObject({
      code: deB.code,
      merchant: { id: b.usuario.id },
      store: { name: 'Carnes Secretas de B', isOpen: true },
    });
  });
});

describe('RB-01 si falla la auditoría del intento', () => {
  it('RB-01 la respuesta sigue siendo el mismo 403 y el fallo queda en el log', async () => {
    const t = await crearAppPrueba({
      capturarLogs: true,
      ajustar: (builder) =>
        builder.overrideProvider(AUDIT_RECORDER).useValue({
          registrar: () => Promise.reject(new Error('audit_log no disponible')),
        }),
    });
    try {
      await t.limpiar();
      const comerciante = await sesionDe(t, 'COMERCIANTE');
      const porRol = await request(t.http).get(`${API}/stalls`).set(comerciante.auth).expect(403);
      const res = await request(t.http)
        .get(`${API}/me/stalls/${randomUUID()}`)
        .set(comerciante.auth)
        .expect(403);
      expect(res.text).toBe(porRol.text);
      expect(
        t.logs.some((linea) => linea.includes('No se pudo auditar el acceso denegado a GET')),
      ).toBe(true);
    } finally {
      await t.cerrar();
    }
  });
});
