import { createHash } from 'node:crypto';
import type { EstadoCuenta } from '@mercado/shared';
import type { Usuario } from '../domain/usuario.js';
import { ProcesarRecuperacionUseCase } from './procesar-recuperacion.use-case.js';

const AHORA = new Date('2026-11-08T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const EMAIL = 'rosa@mail.com';
const SOLICITUD = { email: EMAIL, ip: '181.65.10.20', requestId: 'req-1' };
const sha256 = (texto: string) => createHash('sha256').update(texto).digest('hex');

const usuarioEn = (estado: EstadoCuenta): Usuario => ({
  id: 'u1',
  email: EMAIL,
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  rol: 'CLIENTE',
  estado,
  passwordHash: estado === 'PENDIENTE_ACTIVACION' ? null : '$argon2id$hash',
  creadoVia: 'AUTORREGISTRO',
  creadoPor: null,
  creadoEn: AHORA,
  activadoEn: estado === 'PENDIENTE_ACTIVACION' ? null : AHORA,
  contrasenaCambiadaEn: null,
});

function preparar(usuario: Usuario | null) {
  const usuarios = { buscarPorEmail: vi.fn().mockResolvedValue(usuario) };
  const tokens = { emitir: vi.fn().mockResolvedValue(undefined) };
  const correo = { encolar: vi.fn().mockResolvedValue('ENCOLADO') };
  const auditoria = { registrar: vi.fn().mockResolvedValue(undefined) };
  const transacciones = {
    ejecutar: vi.fn(async (trabajo: (tx: never) => Promise<unknown>) => trabajo(TX)),
  };
  const config = { APP_WEB_URL: 'https://mercado.pe', AUTH_RECOVERY_TTL_SECONDS: 1800 };
  const casoDeUso = new ProcesarRecuperacionUseCase(
    config,
    transacciones as never,
    usuarios as never,
    tokens as never,
    correo as never,
    auditoria,
    { ahora: () => AHORA },
  );
  return { casoDeUso, usuarios, tokens, correo, auditoria };
}

const CASOS = {
  inexistente: null,
  PENDIENTE_ACTIVACION: usuarioEn('PENDIENTE_ACTIVACION'),
  SUSPENDIDA: usuarioEn('SUSPENDIDA'),
  ACTIVA: usuarioEn('ACTIVA'),
};

describe('ProcesarRecuperacionUseCase (worker de recuperación)', () => {
  it('FR-017 FR-018 una cuenta inexistente, PENDIENTE o SUSPENDIDA no emite enlace ni envía correo', async () => {
    for (const caso of ['inexistente', 'PENDIENTE_ACTIVACION', 'SUSPENDIDA'] as const) {
      const { casoDeUso, tokens, correo } = preparar(CASOS[caso]);

      // Termina sin error ni efectos visibles: el trabajo no se reintenta.
      await expect(casoDeUso.ejecutar(SOLICITUD), caso).resolves.toBeUndefined();

      expect(tokens.emitir, caso).not.toHaveBeenCalled();
      expect(correo.encolar, caso).not.toHaveBeenCalled();
    }
  });

  it('FR-018 solo una cuenta ACTIVA recibe un enlace de 30 min, enviado por la cola de correo', async () => {
    const { casoDeUso, tokens, correo } = preparar(CASOS.ACTIVA);

    await casoDeUso.ejecutar(SOLICITUD);

    const enviado = correo.encolar.mock.calls[0]![0] as { para: string; texto: string };
    expect(enviado.para).toBe(EMAIL);
    const token = /\/restablecer#t=([A-Za-z0-9_-]{43})/.exec(enviado.texto)![1]!;
    expect(enviado.texto).toMatch(/30 minutos/);
    // Solo se guarda el SHA-256 del token (FR-020).
    expect(tokens.emitir).toHaveBeenCalledWith(
      {
        usuarioId: 'u1',
        proposito: 'RECUPERACION',
        tokenHash: sha256(token),
        enviadoA: EMAIL,
        expiraEn: new Date(AHORA.getTime() + 1800 * 1000),
      },
      AHORA,
      TX,
    );
  });

  it('FR-018 emitir un enlace nuevo invalida el anterior', async () => {
    // El repositorio invalida el vigente y guarda el nuevo en la misma transacción (índice único
    // parcial de data-model.md); aquí, cada trabajo emite un token distinto por `emitir`.
    const { casoDeUso, tokens } = preparar(CASOS.ACTIVA);

    await casoDeUso.ejecutar(SOLICITUD);
    await casoDeUso.ejecutar(SOLICITUD);

    expect(tokens.emitir).toHaveBeenCalledTimes(2);
    const [primero, segundo] = tokens.emitir.mock.calls.map(
      ([nuevo]) => (nuevo as { tokenHash: string }).tokenHash,
    );
    expect(primero).not.toBe(segundo);
  });

  it('Principio X si el correo no se encola el trabajo falla para reintentarse, sin el email en el error', async () => {
    const { casoDeUso, correo, auditoria } = preparar(CASOS.ACTIVA);
    correo.encolar.mockResolvedValueOnce('NO_ENCOLADO');

    const error = await casoDeUso.ejecutar(SOLICITUD).catch((e: unknown) => e as Error);

    expect(error).toBeInstanceOf(Error);
    expect((error as Error).message).not.toContain('mail.com');
    // No se audita un envío que no ocurrió; lo hará el reintento.
    expect(auditoria.registrar).not.toHaveBeenCalled();
  });

  it('RB-12 FR-035 audita RECUPERACION_SOLICITADA con la ip y el request_id del trabajo y sin el token', async () => {
    for (const [caso, usuario] of Object.entries(CASOS)) {
      const { casoDeUso, correo, auditoria } = preparar(usuario);

      await casoDeUso.ejecutar(SOLICITUD);

      expect(auditoria.registrar, caso).toHaveBeenCalledTimes(1);
      expect(auditoria.registrar, caso).toHaveBeenCalledWith({
        accion: 'RECUPERACION_SOLICITADA',
        actorId: null,
        actorRol: null,
        entidadTipo: 'EMAIL',
        entidadId: EMAIL,
        resultado: 'OK',
        detalles: caso === 'ACTIVA' ? { correo: 'ENCOLADO' } : {},
        ip: '181.65.10.20',
        requestId: 'req-1',
      });
      if (caso === 'ACTIVA') {
        const texto = (correo.encolar.mock.calls[0]![0] as { texto: string }).texto;
        const token = /#t=([A-Za-z0-9_-]{43})/.exec(texto)![1]!;
        expect(JSON.stringify(auditoria.registrar.mock.calls)).not.toContain(token);
        expect(JSON.stringify(auditoria.registrar.mock.calls)).not.toContain(sha256(token));
      }
    }
  });
});
