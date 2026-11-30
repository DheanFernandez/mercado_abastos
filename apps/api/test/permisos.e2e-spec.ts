import { ROLES, type Rol } from '@mercado/shared';
import request from 'supertest';
import { AUDIT_RECORDER } from '../src/modules/audit/application/audit-recorder.port.js';
import {
  CONTRASENA,
  crearUsuario,
  huellaDelSistema,
  sesionesPorRol,
  type SesionDePrueba,
} from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import type { Usuario } from '../src/modules/auth/domain/usuario.js';
import { MATRIZ, type FilaMatriz, type IdsObjetivo } from './permisos/matriz.js';
import { crearCategoria } from './setup/catalogo.js';
import { asociarDirecto, crearPuesto, crearSector } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const PREFIJO = '/api/v1';

function rutaDe(fila: FilaMatriz, ids: IdsObjetivo): string {
  return `${PREFIJO}${fila.ruta.replace('{id}', ids[fila.objetivo ?? 'usuario'])}`;
}

function peticion(t: AppPrueba, fila: FilaMatriz, ids: IdsObjetivo) {
  const req = request(t.http)[fila.metodo](rutaDe(fila, ids)).set(desdeIp(ipAleatoria()));
  if (!fila.cuerpo) return req;
  return req.send(typeof fila.cuerpo === 'function' ? fila.cuerpo(ids) : fila.cuerpo);
}

const casosDenegados = MATRIZ.flatMap((fila) =>
  ROLES.filter((rol) => !fila.rolesPermitidos.includes(rol)).map((rol) => ({ ...fila, rol })),
);
const casosPermitidos = MATRIZ.flatMap((fila) =>
  fila.rolesPermitidos.map((rol) => ({ ...fila, rol })),
);

describe('matriz de permisos', () => {
  let t: AppPrueba;
  let sesiones: Record<Rol, SesionDePrueba>;
  // Usuario sobre el que actúan las rutas con {id}: así las filas permitidas (p. ej. suspender) no
  // afectan a las sesiones con las que se prueban los demás casos.
  let objetivo: Usuario;
  // Recursos de la 002 sobre los que actúan sus filas (`objetivo` de FilaMatriz).
  let ids: IdsObjetivo;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    sesiones = await sesionesPorRol(t);
    objetivo = await crearUsuario(t, { rol: 'CLIENTE' });
    const sector = await crearSector(t, sesiones.ADMIN, 'Sector objetivo de la matriz');
    const puesto = await crearPuesto(t, sesiones.ADMIN, { sectorId: sector.id, code: 'OBJ-1' });
    const propio = await crearPuesto(t, sesiones.ADMIN, { sectorId: sector.id, code: 'OBJ-2' });
    await asociarDirecto(t, {
      puestoId: propio.id,
      comercianteId: sesiones.COMERCIANTE.usuario.id,
      adminId: sesiones.ADMIN.usuario.id,
      estado: 'ACTIVO',
    });
    const categoria = await crearCategoria(t, sesiones.ADMIN, 'Categoría objetivo de la matriz');
    ids = {
      usuario: objetivo.id,
      sector: sector.id,
      puesto: puesto.id,
      puestoPropio: propio.id,
      categoria: categoria.id,
    };
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('cubre todas las rutas protegidas con al menos un rol denegado o permitido', () => {
    expect(MATRIZ.length).toBeGreaterThan(0);
    expect(casosDenegados.length + casosPermitidos.length).toBe(MATRIZ.length * ROLES.length);
  });

  it.each(casosDenegados)(
    'SC-003 FR-030 $rol recibe 403 en $metodo $ruta y el sistema no cambia',
    async (caso) => {
      const antes = await huellaDelSistema(t);

      const respuesta = await peticion(t, caso, ids).set(sesiones[caso.rol].auth).expect(403);

      expect(respuesta.body).toEqual({
        statusCode: 403,
        code: 'ACCESO_DENEGADO',
        message: expect.any(String),
      });
      expect(await huellaDelSistema(t)).toBe(antes);
    },
  );

  it.each(MATRIZ)('FR-030 sin sesión recibe 401 NO_AUTENTICADO en $metodo $ruta', async (fila) => {
    const respuesta = await peticion(t, fila, ids).expect(401);
    expect(respuesta.body.code).toBe('NO_AUTENTICADO');
  });

  it.each(casosPermitidos)(
    'FR-030 un rol permitido ($rol) no recibe 401 ni 403 en $metodo $ruta',
    async (caso) => {
      const respuesta = await peticion(t, caso, ids).set(sesiones[caso.rol].auth);
      expect([401, 403]).not.toContain(respuesta.status);
    },
  );

  it('SC-002 las 7 rutas públicas del marketplace responden sin sesión (ni 401 ni 403) y las 10 privadas de pedidos la exigen', async () => {
    const un = '6f1c1e9e-2f7a-4d3b-9c55-0d5b1f3a7e21';
    const publicas = [
      '/marketplace/stores',
      `/marketplace/stores/${un}`,
      `/marketplace/stores/${un}/products`,
      '/marketplace/categories',
      '/marketplace/products',
      `/marketplace/products/lookup?ids=${un}`,
      `/marketplace/products/${un}`,
    ];
    expect(publicas).toHaveLength(7);
    for (const ruta of publicas) {
      const r = await request(t.http).get(`${PREFIJO}${ruta}`).set(desdeIp(ipAleatoria()));
      expect([401, 403], ruta).not.toContain(r.status);
    }
    const privadasDePedidos = MATRIZ.filter(
      (f) => f.ruta.startsWith('/orders') || /^\/me\/(orders|sub-orders)/.test(f.ruta),
    );
    expect(privadasDePedidos).toHaveLength(10); // 11 de la 005+008 − deliver del comerciante (spec 009)
  });

  it('FR-032 cada 403 crea un ACCESO_DENEGADO con metodo, ruta y rolesPermitidos', async () => {
    for (const caso of casosDenegados) {
      const sesion = sesiones[caso.rol];
      const ip = ipAleatoria();
      const ruta = rutaDe(caso, ids);
      const respuesta = await request(t.http)
        [caso.metodo](`${ruta}?page=1`)
        .set(desdeIp(ip))
        .set(sesion.auth)
        .expect(403);

      const [fila] = await t.sql`
        select actor_id, actor_role, entity_type, entity_id, result, details, host(ip) as ip
        from audit_log where action = 'ACCESO_DENEGADO' and request_id = ${respuesta.headers['x-request-id']}`;
      expect(fila, `${caso.rol} ${caso.metodo} ${caso.ruta}`).toEqual({
        actor_id: sesion.usuario.id,
        actor_role: caso.rol,
        entity_type: 'RUTA',
        entity_id: ruta,
        result: 'RECHAZADO',
        details: {
          metodo: caso.metodo.toUpperCase(),
          ruta,
          rolesPermitidos: caso.rolesPermitidos,
        },
        ip,
      });
    }
  });

  it('FR-032 una ruta de 5.000 caracteres deja exactamente un ACCESO_DENEGADO con la ruta recortada a 256 (spec 002, aclaración FR-026)', async () => {
    const ruta = `${PREFIJO}/users/${'x'.repeat(5000)}`;
    const respuesta = await request(t.http)
      .get(ruta)
      .set(desdeIp(ipAleatoria()))
      .set(sesiones.CLIENTE.auth)
      .expect(403);

    const filas = await t.sql`
      select entity_type, entity_id, details
      from audit_log where action = 'ACCESO_DENEGADO' and request_id = ${respuesta.headers['x-request-id']}`;
    expect(filas).toEqual([
      {
        entity_type: 'RUTA',
        entity_id: ruta.slice(0, 256),
        details: { metodo: 'GET', ruta: ruta.slice(0, 256), rolesPermitidos: ['ADMIN'] },
      },
    ]);
  });

  it('FR-032 un 403 que no viene del guard de roles (CUENTA_SUSPENDIDA en el login) no genera ACCESO_DENEGADO', async () => {
    const suspendido = await crearUsuario(t, { estado: 'SUSPENDIDA', rol: 'COMERCIANTE' });
    const contar = async () =>
      (await t.sql`select count(*)::int as n from audit_log where action = 'ACCESO_DENEGADO'`)[0]!
        .n as number;
    const antes = await contar();

    await request(t.http)
      .post(`${PREFIJO}/auth/login`)
      .set(desdeIp(ipAleatoria()))
      .send({ email: suspendido.email, password: CONTRASENA })
      .expect(403);

    expect(await contar()).toBe(antes);
  });
});

describe('matriz de permisos con la auditoría caída', () => {
  it('FR-032 si falla la auditoría del 403 la respuesta sigue siendo 403', async () => {
    const t = await crearAppPrueba({
      capturarLogs: true,
      ajustar: (builder) =>
        builder.overrideProvider(AUDIT_RECORDER).useValue({
          registrar: () => Promise.reject(new Error('audit_log no disponible')),
        }),
    });
    try {
      await t.limpiar();
      const sesiones = await sesionesPorRol(t);
      const [caso] = casosDenegados;

      // La primera fila es de la 001 (GET /users): solo usa el id de usuario.
      const id = sesiones.CLIENTE.usuario.id;
      const respuesta = await peticion(t, caso!, {
        usuario: id,
        sector: id,
        puesto: id,
        puestoPropio: id,
        categoria: id,
      })
        .set(sesiones[caso!.rol].auth)
        .expect(403);

      expect(respuesta.body.code).toBe('ACCESO_DENEGADO');
      expect(t.logs.some((linea) => linea.includes('No se pudo auditar el acceso denegado'))).toBe(
        true,
      );
    } finally {
      await t.cerrar();
    }
  });
});
