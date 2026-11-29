import { ConsoleLogger } from '@nestjs/common';
import request from 'supertest';
import { sembrarAdmin } from '../src/scripts/sembrar-admin.js';
import { crearUsuario } from './setup/fixtures.js';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { rutasRegistradas } from './setup/rutas.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const SEMILLA = {
  SEED_ADMIN_EMAIL: '  Admin.Inicial@Mercado.pe ',
  SEED_ADMIN_NAME: 'Admin Inicial',
  SEED_ADMIN_PHONE: '987 000 111',
  SEED_ADMIN_PASSWORD: 'clave-semilla-SUPER-secreta',
};
const EMAIL = 'admin.inicial@mercado.pe';

/** Logger de Nest que guarda todo lo que escribiría, para revisar la salida completa (SC-008). */
class LoggerCaptura extends ConsoleLogger {
  constructor(private readonly destino: string[]) {
    super({ logLevels: ['log', 'error', 'warn', 'debug', 'verbose', 'fatal'] });
  }

  protected override printMessages(messages: unknown[], context?: string): void {
    this.destino.push(`[${context ?? ''}] ${messages.map((m) => JSON.stringify(m)).join(' ')}`);
  }
}

describe('script semilla del admin inicial (db:seed-admin)', () => {
  let t: AppPrueba;
  const salida: string[] = [];

  const sembrar = (extra: Record<string, string | undefined> = {}) =>
    sembrarAdmin({
      // Solo la BD y SEED_ADMIN_*: sin REDIS_URL, JWT_SECRET ni las demás variables de la API.
      env: { DATABASE_URL: process.env.DATABASE_URL, ...SEMILLA, ...extra },
      salida: (linea) => salida.push(linea),
      logger: new LoggerCaptura(salida),
    });

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
  });

  afterAll(async () => {
    await t.cerrar();
  });

  it('FR-023 H5-1 en una BD vacía crea un admin ACTIVA con created_via SEED que puede iniciar sesión', async () => {
    expect(await t.sql`select id from users`).toHaveLength(0);

    await expect(sembrar()).resolves.toBe('CREADO');

    const filas = await t.sql`
      select email, name, phone, role, status, created_via, created_by, activated_at
      from users`;
    expect(filas).toEqual([
      {
        email: EMAIL,
        name: 'Admin Inicial',
        phone: '987000111',
        role: 'ADMIN',
        status: 'ACTIVA',
        created_via: 'SEED',
        created_by: null,
        activated_at: expect.anything(),
      },
    ]);
    const login = await request(t.http)
      .post('/api/v1/auth/login')
      .set(desdeIp(ipAleatoria()))
      .send({ email: EMAIL, password: SEMILLA.SEED_ADMIN_PASSWORD })
      .expect(200);
    expect(login.body.user).toMatchObject({ email: EMAIL, role: 'ADMIN', status: 'ACTIVA' });
  });

  it('FR-023 H5-2 ejecutarlo otra vez no duplica ni cambia la contraseña', async () => {
    const [antes] = await t.sql`select id, password_hash from users where email = ${EMAIL}`;

    await expect(sembrar({ SEED_ADMIN_PASSWORD: 'otra-clave-distinta-123' })).resolves.toBe(
      'EXISTENTE',
    );

    const despues = await t.sql`select id, password_hash from users where email = ${EMAIL}`;
    expect(despues).toEqual([antes]);
    await request(t.http)
      .post('/api/v1/auth/login')
      .set(desdeIp(ipAleatoria()))
      .send({ email: EMAIL, password: SEMILLA.SEED_ADMIN_PASSWORD })
      .expect(200);
  });

  it('FR-023 audita USUARIO_CREADO con details.via seed', async () => {
    const [admin] = await t.sql`select id from users where email = ${EMAIL}`;

    const auditoria = await t.sql`
      select actor_id, entity_type, result, details from audit_log
      where action = 'USUARIO_CREADO' and entity_id = ${admin!.id}`;

    // Una sola vez, aunque el script se ejecutó dos veces.
    expect(auditoria).toEqual([
      {
        actor_id: null,
        entity_type: 'USUARIO',
        result: 'OK',
        details: { rol: 'ADMIN', via: 'seed' },
      },
    ]);
  });

  it('FR-023 sin variables o con datos inválidos falla nombrando la variable y sin mostrar valores', async () => {
    const usuariosAntes = await t.sql`select id from users`;

    await expect(sembrar({ SEED_ADMIN_PASSWORD: undefined })).rejects.toThrow(
      /SEED_ADMIN_PASSWORD/,
    );
    const error = await sembrar({ SEED_ADMIN_PHONE: '12345', SEED_ADMIN_PASSWORD: 'corta' }).catch(
      (e: unknown) => e as Error,
    );
    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).toMatch(/SEED_ADMIN_PHONE/);
    expect((error as Error).message).toMatch(/SEED_ADMIN_PASSWORD/);
    expect((error as Error).message).not.toContain('12345');
    expect((error as Error).message).not.toContain('corta');

    expect(await t.sql`select id from users`).toEqual(usuariosAntes);
  });

  it('FR-023 solo exige DATABASE_URL y SEED_ADMIN_*: sin DATABASE_URL falla nombrándola', async () => {
    await expect(sembrar({ DATABASE_URL: undefined })).rejects.toThrow(/DATABASE_URL/);
    const error = (await sembrar({ DATABASE_URL: undefined }).catch((e: unknown) => e)) as Error;
    expect(error.message).not.toMatch(/REDIS_URL|JWT_SECRET|SUPABASE/);
  });

  it('FR-023 si el email es de una cuenta con otro rol falla (código 1 en el script) sin modificarla', async () => {
    const comerciante = await crearUsuario(t, { rol: 'COMERCIANTE' });
    const antes = await t.sql`select * from users where id = ${comerciante.id}`;
    const auditoriaAntes = await t.sql`select count(*)::int as n from audit_log`;

    const error = (await sembrar({ SEED_ADMIN_EMAIL: comerciante.email }).catch(
      (e: unknown) => e,
    )) as Error;

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe('ErrorSemilla');
    expect(error.message).toContain('COMERCIANTE');
    expect(error.message).not.toContain(SEMILLA.SEED_ADMIN_PASSWORD);
    expect(await t.sql`select * from users where id = ${comerciante.id}`).toEqual(antes);
    expect(await t.sql`select count(*)::int as n from audit_log`).toEqual(auditoriaAntes);
  });

  it('SC-008 la salida del script no contiene la contraseña', async () => {
    const [{ password_hash }] = (await t.sql`
      select password_hash from users where email = ${EMAIL}`) as [{ password_hash: string }];
    const todo = salida.join('\n');

    expect(salida.length).toBeGreaterThan(0);
    expect(todo).toContain(EMAIL);
    for (const secreto of [
      SEMILLA.SEED_ADMIN_PASSWORD,
      'otra-clave-distinta-123',
      'corta',
      password_hash,
    ]) {
      expect(todo).not.toContain(secreto);
    }
  });

  it('FR-023 H5-5 no existe ninguna ruta pública que cree un admin', async () => {
    const publicas = rutasRegistradas(t)
      .filter((ruta) => ruta.publica)
      .map((ruta) => ruta.clave)
      .filter((clave) => !clave.startsWith('GET /health'))
      // Specs 005+006: el marketplace es público pero solo de lectura (ningún POST ni cambio).
      .filter((clave) => !clave.startsWith('GET /marketplace/'))
      // Spec 008: el webhook de Mercado Pago es público pero solo acepta avisos con firma válida.
      .filter((clave) => clave !== 'POST /payments/webhook');
    // Las únicas rutas públicas son las de sesión, registro, recuperación y activación (FR-031).
    for (const clave of publicas) {
      expect(clave).toMatch(
        /^POST \/auth\/(register|login|refresh|logout|activate|password\/forgot|password\/reset)$/,
      );
    }

    // El registro ignora el rol pedido (FR-006) y el alta exige sesión de admin.
    const email = `quiere-ser-admin-${Date.now()}@mail.com`;
    const registro = await request(t.http)
      .post('/api/v1/auth/register')
      .set(desdeIp(ipAleatoria()))
      .send({
        name: 'Visitante',
        email,
        phone: '987654321',
        password: 'clave-123456',
        role: 'ADMIN',
      })
      .expect(201);
    expect(registro.body.user.role).toBe('CLIENTE');
    await request(t.http)
      .post('/api/v1/users')
      .send({ name: 'Visitante', email: `otro-${email}`, phone: '987654321', role: 'ADMIN' })
      .expect(401);
    const [{ n }] = (await t.sql`
      select count(*)::int as n from users where role = 'ADMIN'`) as [{ n: number }];
    expect(n).toBe(1);
  });
});
