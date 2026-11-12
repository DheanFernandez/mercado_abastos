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
import { MATRIZ, type FilaMatriz } from './permisos/matriz.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const PREFIJO = '/api/v1';

function peticion(t: AppPrueba, fila: FilaMatriz, idUsuario: string) {
  const ruta = `${PREFIJO}${fila.ruta.replace('{id}', idUsuario)}`;
  const req = request(t.http)[fila.metodo](ruta).set(desdeIp(ipAleatoria()));
  return fila.cuerpo ? req.send(fila.cuerpo) : req;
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

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    sesiones = await sesionesPorRol(t);
    objetivo = await crearUsuario(t, { rol: 'CLIENTE' });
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

      const respuesta = await peticion(t, caso, objetivo.id)
        .set(sesiones[caso.rol].auth)
        .expect(403);

      expect(respuesta.body).toEqual({
        statusCode: 403,
        code: 'ACCESO_DENEGADO',
        message: expect.any(String),
      });
      expect(await huellaDelSistema(t)).toBe(antes);
    },
  );

  it.each(MATRIZ)('FR-030 sin sesión recibe 401 NO_AUTENTICADO en $metodo $ruta', async (fila) => {
    const respuesta = await peticion(t, fila, objetivo.id).expect(401);
    expect(respuesta.body.code).toBe('NO_AUTENTICADO');
  });

  it.each(casosPermitidos)(
    'FR-030 un rol permitido ($rol) no recibe 401 ni 403 en $metodo $ruta',
    async (caso) => {
      const respuesta = await peticion(t, caso, objetivo.id).set(sesiones[caso.rol].auth);
      expect([401, 403]).not.toContain(respuesta.status);
    },
  );

  it('FR-032 cada 403 crea un ACCESO_DENEGADO con metodo, ruta y rolesPermitidos', async () => {
    for (const caso of casosDenegados) {
      const sesion = sesiones[caso.rol];
      const ip = ipAleatoria();
      const ruta = `${PREFIJO}${caso.ruta.replace('{id}', objetivo.id)}`;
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

      const respuesta = await peticion(t, caso!, sesiones.CLIENTE.usuario.id)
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
