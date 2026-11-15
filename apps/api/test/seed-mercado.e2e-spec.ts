import request from 'supertest';
import {
  COMERCIANTES_SEMILLA,
  CONTRASENA_COMERCIANTES_LOCAL,
  sembrarMercado,
} from '../src/scripts/sembrar-mercado.js';
import { crearUsuario, huellaDelSistema } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { API } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// T070: semilla del mercado local (pnpm dev:seed-market). La protección "solo BD local" es la misma
// `exigirBdLocal` de dev:seed-admin; aquí se prueba el contenido y la idempotencia.

describe('semilla del mercado local (dev:seed-market)', () => {
  let t: AppPrueba;
  let emailAdmin: string;
  const salida: string[] = [];
  const sembrar = () => sembrarMercado(t.app, { emailAdmin, salida: (l) => salida.push(l) });

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    emailAdmin = (await crearUsuario(t, { rol: 'ADMIN' })).email;
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('T070 sin un admin activo falla sin crear nada', async () => {
    const antes = await huellaDelSistema(t);
    await expect(
      sembrarMercado(t.app, { emailAdmin: 'nadie@mercado.local', salida: () => {} }),
    ).rejects.toThrow(/dev:seed-admin/);
    expect(await huellaDelSistema(t)).toBe(antes);
  });

  it('T070 crea 10 sectores, 200 puestos y 5 comerciantes activados con sus puestos', async () => {
    const r = await sembrar();

    expect(r).toEqual({
      sectoresCreados: 10,
      puestosCreados: 200,
      comerciantesCreados: 5,
      asociaciones: 12,
      totalPuestos: 200,
    });
    const estados = await t.sql<{ code: string; status: string; is_open: boolean }[]>`
      select p.code, p.status, s.is_open from stalls p join stores s on s.stall_id = p.id
      where p.merchant_id is not null order by p.code`;
    expect(estados).toHaveLength(12);
    expect(estados.find((e) => e.code === 'CAR-01')).toEqual({
      code: 'CAR-01',
      status: 'ACTIVO',
      is_open: true,
    });
    // FR-007: suspender o desactivar cierra la tienda.
    expect(estados.find((e) => e.code === 'VER-01')).toMatchObject({
      status: 'SUSPENDIDO',
      is_open: false,
    });
    expect(estados.find((e) => e.code === 'PES-02')).toMatchObject({
      status: 'INACTIVO',
      is_open: false,
    });
    // Todo pasó por los casos de uso: cada asociación queda auditada una vez. audit_log no se
    // vacía entre archivos, así que se cuentan solo las de los puestos de esta semilla.
    const [{ n }] = (await t.sql`
      select count(*)::int as n from audit_log
      where action = 'COMERCIANTE_ASOCIADO'
        and entity_id in (select id::text from stalls where merchant_id is not null)`) as [
      { n: number },
    ];
    expect(n).toBe(12);
  }, 60_000);

  it('T070 los comerciantes inician sesión con la contraseña local y ven sus puestos', async () => {
    const { email, puestos } = COMERCIANTES_SEMILLA[0]!;
    const login = await request(t.http)
      .post(`${API}/auth/login`)
      .set(desdeIp(ipAleatoria()))
      .send({ email, password: CONTRASENA_COMERCIANTES_LOCAL })
      .expect(200);
    expect(login.body.user).toMatchObject({ role: 'COMERCIANTE', status: 'ACTIVA' });

    const mios = await request(t.http)
      .get(`${API}/me/stalls`)
      .set({ Authorization: `Bearer ${login.body.accessToken}` })
      .expect(200);
    expect((mios.body as { code: string }[]).map((p) => p.code).sort()).toEqual(
      puestos.map((p) => p.codigo).sort(),
    );
  });

  it('T070 ejecutarla otra vez no crea ni cambia nada', async () => {
    const antes = await huellaDelSistema(t);

    const r = await sembrar();

    expect(r).toEqual({
      sectoresCreados: 0,
      puestosCreados: 0,
      comerciantesCreados: 0,
      asociaciones: 0,
      totalPuestos: 200,
    });
    expect(await huellaDelSistema(t)).toBe(antes);
  }, 60_000);
});
