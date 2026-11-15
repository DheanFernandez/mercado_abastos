import { randomBytes, randomUUID } from 'node:crypto';
import postgres from 'postgres';

// Restricciones de la BD como red de seguridad (principio IV), comprobadas directamente con SQL
// sobre la BD de pruebas a la que el globalSetup aplicó supabase/migrations.

const sql = postgres(process.env.DATABASE_URL!, { max: 2, onnotice: () => {} });

const hashHex = () => randomBytes(32).toString('hex');

async function insertarUsuario(datos: Record<string, unknown> = {}) {
  const fila = {
    email: `u-${randomUUID()}@mail.com`,
    name: 'Ana Quispe',
    phone: '987654321',
    role: 'CLIENTE',
    status: 'ACTIVA',
    password_hash: '$argon2id$v=19$m=19456,t=2,p=1$x$y',
    created_via: 'AUTORREGISTRO',
    ...datos,
  };
  const [usuario] = await sql<{ id: string }[]>`insert into users ${sql(fila)} returning id`;
  return usuario;
}

async function insertarAuditoria() {
  const [fila] = await sql<{ id: number }[]>`
    insert into audit_log (action, entity_type, entity_id, result)
    values ('REGISTRO', 'USUARIO', ${randomUUID()}, 'OK') returning id`;
  return fila;
}

describe('esquema de la spec 001', () => {
  beforeEach(async () => {
    await sql`truncate users, auth_sessions, auth_refresh_tokens, auth_one_time_tokens, account_status_log cascade`;
  });

  afterAll(async () => {
    await sql.end();
  });

  it("FR-036 UPDATE, DELETE y TRUNCATE sobre audit_log fallan con 'audit_log es de solo inserción'", async () => {
    const { id } = await insertarAuditoria();

    await expect(sql`update audit_log set result = 'RECHAZADO' where id = ${id}`).rejects.toThrow(
      'audit_log es de solo inserción',
    );
    await expect(sql`delete from audit_log where id = ${id}`).rejects.toThrow(
      'audit_log es de solo inserción',
    );
    await expect(sql`truncate audit_log`).rejects.toThrow('audit_log es de solo inserción');

    const [fila] = await sql`select result from audit_log where id = ${id}`;
    expect(fila.result).toBe('OK');
  });

  it('FR-035 audit_log rechaza una acción o un resultado fuera del catálogo', async () => {
    await expect(
      sql`insert into audit_log (action, entity_type, entity_id, result) values ('BORRADO', 'USUARIO', 'x', 'OK')`,
    ).rejects.toThrow('audit_log_action_valida');
    await expect(
      sql`insert into audit_log (action, entity_type, entity_id, result) values ('REGISTRO', 'USUARIO', 'x', 'QUIZAS')`,
    ).rejects.toThrow('audit_log_result_valido');
  });

  it('FR-003 CHECK rechaza un email sin normalizar y UNIQUE rechaza el duplicado', async () => {
    await expect(insertarUsuario({ email: 'Ana@Mail.com' })).rejects.toThrow(
      'users_email_normalizado',
    );
    await expect(insertarUsuario({ email: ' ana@mail.com' })).rejects.toThrow(
      'users_email_normalizado',
    );

    await insertarUsuario({ email: 'ana@mail.com' });
    await expect(insertarUsuario({ email: 'ana@mail.com' })).rejects.toThrow('users_email_unique');
    // FR-003: el teléfono no es único.
    await expect(insertarUsuario({ email: 'otra@mail.com' })).resolves.toBeDefined();
  });

  it('FR-005 CHECK rechaza nombre y teléfono inválidos', async () => {
    await expect(insertarUsuario({ name: 'A' })).rejects.toThrow('users_name_longitud');
    await expect(insertarUsuario({ phone: '887654321' })).rejects.toThrow('users_phone_formato');
  });

  it('FR-022 CHECK impide un CLIENTE no autorregistrado y un autorregistro no CLIENTE', async () => {
    await expect(insertarUsuario({ role: 'CLIENTE', created_via: 'ADMIN' })).rejects.toThrow(
      'users_cliente_autorregistro',
    );
    await expect(insertarUsuario({ role: 'CLIENTE', created_via: 'SEED' })).rejects.toThrow(
      'users_cliente_autorregistro',
    );
    await expect(
      insertarUsuario({ role: 'COMERCIANTE', created_via: 'AUTORREGISTRO' }),
    ).rejects.toThrow('users_autorregistro_cliente');
    await expect(insertarUsuario({ role: 'ADMIN', created_via: 'SEED' })).resolves.toBeDefined();
  });

  it('FR-002 CHECK de contraseña según estado', async () => {
    await expect(insertarUsuario({ status: 'ACTIVA', password_hash: null })).rejects.toThrow(
      'users_activa_con_contrasena',
    );
    await expect(
      insertarUsuario({ role: 'REPARTIDOR', created_via: 'ADMIN', status: 'PENDIENTE_ACTIVACION' }),
    ).rejects.toThrow('users_pendiente_sin_contrasena');
    await expect(
      insertarUsuario({
        role: 'REPARTIDOR',
        created_via: 'ADMIN',
        status: 'PENDIENTE_ACTIVACION',
        password_hash: null,
      }),
    ).resolves.toBeDefined();
    // Una cuenta suspendida puede tener o no contraseña.
    await expect(
      insertarUsuario({
        role: 'REPARTIDOR',
        created_via: 'ADMIN',
        status: 'SUSPENDIDA',
        password_hash: null,
      }),
    ).resolves.toBeDefined();
    await expect(insertarUsuario({ status: 'SUSPENDIDA' })).resolves.toBeDefined();
  });

  it('FR-018 índice parcial: un solo token vigente por usuario y propósito', async () => {
    const { id } = await insertarUsuario();
    const token = (purpose: string) => ({
      user_id: id,
      purpose,
      token_hash: hashHex(),
      sent_to: 'ana@mail.com',
      expires_at: new Date(Date.now() + 60_000),
    });

    const [primero] = await sql<
      { id: string }[]
    >`insert into auth_one_time_tokens ${sql(token('RECUPERACION'))} returning id`;
    await expect(
      sql`insert into auth_one_time_tokens ${sql(token('RECUPERACION'))}`,
    ).rejects.toThrow('auth_one_time_tokens_vigente_uidx');
    // Otro propósito no choca.
    await sql`insert into auth_one_time_tokens ${sql(token('ACTIVACION'))}`;

    await sql`update auth_one_time_tokens set invalidated_at = now() where id = ${primero.id}`;
    await expect(
      sql`insert into auth_one_time_tokens ${sql(token('RECUPERACION'))}`,
    ).resolves.toBeDefined();
  });

  it('R2 un solo refresh token vigente por sesión y revocación siempre con motivo', async () => {
    const { id } = await insertarUsuario();
    const [sesion] = await sql<{ id: string }[]>`
      insert into auth_sessions (user_id, last_activity_at, idle_timeout_seconds, absolute_expires_at)
      values (${id}, now(), 604800, now() + interval '30 days') returning id`;

    await sql`insert into auth_refresh_tokens (session_id, token_hash) values (${sesion.id}, ${hashHex()})`;
    await expect(
      sql`insert into auth_refresh_tokens (session_id, token_hash) values (${sesion.id}, ${hashHex()})`,
    ).rejects.toThrow('auth_refresh_tokens_vigente_uidx');

    await expect(
      sql`update auth_sessions set revoked_at = now() where id = ${sesion.id}`,
    ).rejects.toThrow('auth_sessions_revocacion_con_motivo');
  });

  it('FR-026 el historial de estado exige motivo de 5 a 500 caracteres y otro admin', async () => {
    const { id: usuario } = await insertarUsuario();
    const { id: admin } = await insertarUsuario({ role: 'ADMIN', created_via: 'SEED' });

    await expect(
      sql`insert into account_status_log (user_id, action, reason, admin_id) values (${usuario}, 'SUSPENDER', 'abc', ${admin})`,
    ).rejects.toThrow('account_status_log_reason_longitud');
    await expect(
      sql`insert into account_status_log (user_id, action, reason, admin_id) values (${admin}, 'SUSPENDER', 'Motivo válido', ${admin})`,
    ).rejects.toThrow('account_status_log_no_propio');
  });

  it('R10 RLS habilitado en las 6 tablas', async () => {
    const tablas = [
      'users',
      'auth_sessions',
      'auth_refresh_tokens',
      'auth_one_time_tokens',
      'account_status_log',
      'audit_log',
    ];
    const filas = await sql<{ relname: string; relrowsecurity: boolean }[]>`
      select relname, relrowsecurity from pg_class
      where relnamespace = 'public'::regnamespace and relkind = 'r' and relname in ${sql(tablas)}`;

    expect(filas).toHaveLength(6);
    for (const fila of filas) expect(fila, fila.relname).toMatchObject({ relrowsecurity: true });
  });
});
