import { randomUUID } from 'node:crypto';
import { enTransaccion } from '../src/database/transaction.js';
import {
  AUDIT_RECORDER,
  type AuditRecorder,
  type DatosEntradaAuditoria,
} from '../src/modules/audit/application/audit-recorder.port.js';
import { ContarFallosRecientes } from '../src/modules/audit/application/contar-fallos-recientes.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

describe('módulo audit (integración)', () => {
  let t: AppPrueba;
  let auditoria: AuditRecorder;
  let contador: ContarFallosRecientes;

  beforeAll(async () => {
    t = await crearAppPrueba();
    auditoria = t.app.get<AuditRecorder>(AUDIT_RECORDER);
    contador = t.app.get(ContarFallosRecientes);
  });

  afterAll(async () => {
    await t.cerrar();
  });

  const ahoraBd = async () => new Date((await t.sql<{ now: string }[]>`select now()`)[0].now);

  const fallo = (email: string, causa = 'CREDENCIALES'): DatosEntradaAuditoria => ({
    accion: 'LOGIN_FALLIDO',
    entidadTipo: 'EMAIL',
    entidadId: email,
    resultado: 'RECHAZADO',
    detalles: { causa },
  });

  const contrasenaActualIncorrecta = (email: string, usuarioId: string): DatosEntradaAuditoria => ({
    accion: 'CONTRASENA_CAMBIADA',
    actorId: usuarioId,
    actorRol: 'CLIENTE',
    entidadTipo: 'EMAIL',
    entidadId: email,
    resultado: 'RECHAZADO',
    detalles: { causa: 'CONTRASENA_ACTUAL' },
  });

  const reinicio = (accion: DatosEntradaAuditoria['accion'], usuarioId: string) => ({
    accion,
    actorId: usuarioId,
    actorRol: 'CLIENTE',
    entidadTipo: 'USUARIO',
    entidadId: usuarioId,
    resultado: 'OK' as const,
  });

  const emailNuevo = () => `audit-${randomUUID()}@mail.com`;

  it('FR-038 RB-12 un registro hecho dentro de una transacción revertida no queda guardado', async () => {
    const entidadId = randomUUID();

    await expect(
      enTransaccion(t.db, async (tx) => {
        await auditoria.registrar(
          { accion: 'REGISTRO', entidadTipo: 'USUARIO', entidadId, resultado: 'OK' },
          tx,
        );
        throw new Error('el caso de uso falla después de auditar');
      }),
    ).rejects.toThrow('el caso de uso falla');

    const filas = await t.sql`select 1 from audit_log where entity_id = ${entidadId}`;
    expect(filas).toHaveLength(0);

    await enTransaccion(t.db, (tx) =>
      auditoria.registrar(
        { accion: 'REGISTRO', entidadTipo: 'USUARIO', entidadId, resultado: 'OK' },
        tx,
      ),
    );
    expect(await t.sql`select 1 from audit_log where entity_id = ${entidadId}`).toHaveLength(1);
  });

  it('RB-12 guarda ip, request_id y occurred_at con zona horaria', async () => {
    const entidadId = randomUUID();
    const actorId = randomUUID();
    await auditoria.registrar({
      accion: 'LOGIN_OK',
      actorId,
      actorRol: 'ADMIN',
      entidadTipo: 'USUARIO',
      entidadId,
      resultado: 'OK',
      ip: '181.65.10.20',
      requestId: 'req-audit-1',
      detalles: { sesionId: entidadId },
    });

    const [fila] = await t.sql`
      select actor_id, actor_role, action, entity_type, result, host(ip) as ip, request_id, details,
             pg_typeof(occurred_at)::text as tipo_fecha, occurred_at
      from audit_log where entity_id = ${entidadId}`;
    expect(fila).toMatchObject({
      actor_id: actorId,
      actor_role: 'ADMIN',
      action: 'LOGIN_OK',
      entity_type: 'USUARIO',
      result: 'OK',
      ip: '181.65.10.20',
      request_id: 'req-audit-1',
      details: { sesionId: entidadId },
      tipo_fecha: 'timestamp with time zone',
    });
    expect(Math.abs(new Date(fila.occurred_at as string).getTime() - Date.now())).toBeLessThan(
      60_000,
    );
  });

  it('FR-037 un registro con un secreto en details se rechaza y no se guarda', async () => {
    const entidadId = randomUUID();

    await expect(
      auditoria.registrar({
        ...fallo(entidadId),
        detalles: { causa: 'CREDENCIALES', password: 'no-debe-guardarse' },
      }),
    ).rejects.toThrow(/secreto/);
    expect(await t.sql`select 1 from audit_log where entity_id = ${entidadId}`).toHaveLength(0);
  });

  it('R5 contarFallosRecientes cuenta LOGIN_FALLIDO con causa CREDENCIALES y CONTRASENA_CAMBIADA rechazado con causa CONTRASENA_ACTUAL del email dentro de la ventana', async () => {
    const email = emailNuevo();
    const usuarioId = randomUUID();
    await auditoria.registrar(fallo(email));
    const desde = await ahoraBd();
    await auditoria.registrar(fallo(email));
    await auditoria.registrar(contrasenaActualIncorrecta(email, usuarioId));
    await auditoria.registrar(fallo(emailNuevo()));

    // El primer fallo queda fuera de la ventana; el de otro email no cuenta.
    expect(await contador.contarFallosRecientes(email, usuarioId, desde)).toBe(2);
    expect(await contador.contarFallosRecientes(email, null, new Date(0))).toBe(3);
  });

  it('R5 no cuenta los rechazos por BLOQUEO o SUSPENDIDA y sí los de una cuenta PENDIENTE', async () => {
    const email = emailNuevo();
    for (const causa of ['BLOQUEO', 'SUSPENDIDA']) {
      await auditoria.registrar(fallo(email, causa));
    }
    expect(await contador.contarFallosRecientes(email, null, new Date(0))).toBe(0);

    await auditoria.registrar(fallo(email, 'PENDIENTE'));
    expect(await contador.contarFallosRecientes(email, null, new Date(0))).toBe(1);
  });

  it('R5 FR-019 reinicia el recuento tras el último LOGIN_OK, RECUPERACION_USADA o CUENTA_ACTIVADA del usuario', async () => {
    for (const accion of ['LOGIN_OK', 'RECUPERACION_USADA', 'CUENTA_ACTIVADA'] as const) {
      const email = emailNuevo();
      const usuarioId = randomUUID();
      await auditoria.registrar(fallo(email));
      await auditoria.registrar(fallo(email));
      await auditoria.registrar(reinicio(accion, usuarioId));
      await auditoria.registrar(fallo(email));

      expect(await contador.contarFallosRecientes(email, usuarioId, new Date(0)), accion).toBe(1);
      // El reinicio de otro usuario no afecta a este email.
      expect(await contador.contarFallosRecientes(email, randomUUID(), new Date(0))).toBe(3);
    }
  });
});
