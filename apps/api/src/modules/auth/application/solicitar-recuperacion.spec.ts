import { createHash } from 'node:crypto';
import type { EstadoCuenta } from '@mercado/shared';
import type { Usuario } from '../domain/usuario.js';
import { SolicitarRecuperacionUseCase } from './solicitar-recuperacion.use-case.js';

const AHORA = new Date('2026-11-08T12:00:00Z');
const TX = { soy: 'la transacción' } as never;
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };
const EMAIL = 'rosa@mail.com';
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
  const casoDeUso = new SolicitarRecuperacionUseCase(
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

/** Lanza la solicitud y espera a que termine el trabajo en segundo plano. */
async function solicitar(casoDeUso: SolicitarRecuperacionUseCase, email = EMAIL) {
  const respuesta = casoDeUso.solicitar(email, ctx);
  await casoDeUso.esperarPendientes();
  return respuesta;
}

const CASOS = {
  inexistente: null,
  PENDIENTE_ACTIVACION: usuarioEn('PENDIENTE_ACTIVACION'),
  SUSPENDIDA: usuarioEn('SUSPENDIDA'),
  ACTIVA: usuarioEn('ACTIVA'),
};

describe('SolicitarRecuperacionUseCase', () => {
  it('FR-017 la respuesta es la misma para email inexistente, PENDIENTE, SUSPENDIDA y ACTIVA', async () => {
    for (const [caso, usuario] of Object.entries(CASOS)) {
      const { casoDeUso, usuarios } = preparar(usuario);
      // Vuelve enseguida y sin valor: lo que responde la API no depende del email (ni su tiempo,
      // porque la búsqueda, el enlace y el correo van después).
      expect(casoDeUso.solicitar(EMAIL, ctx), caso).toBeUndefined();
      expect(usuarios.buscarPorEmail, caso).not.toHaveBeenCalled();
      await casoDeUso.esperarPendientes();
      expect(usuarios.buscarPorEmail, caso).toHaveBeenCalledWith(EMAIL);
    }

    // Ni siquiera un fallo de la BD llega a la respuesta: queda en el log.
    const { casoDeUso, usuarios } = preparar(null);
    usuarios.buscarPorEmail.mockRejectedValueOnce(new Error('BD caída'));
    expect(() => casoDeUso.solicitar(EMAIL, ctx)).not.toThrow();
    await expect(casoDeUso.esperarPendientes()).resolves.toBeUndefined();
  });

  it('FR-018 solo una cuenta ACTIVA recibe un enlace de 30 min', async () => {
    for (const [caso, usuario] of Object.entries(CASOS)) {
      const { casoDeUso, tokens, correo } = preparar(usuario);

      await solicitar(casoDeUso);

      if (caso !== 'ACTIVA') {
        expect(tokens.emitir, caso).not.toHaveBeenCalled();
        expect(correo.encolar, caso).not.toHaveBeenCalled();
        continue;
      }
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
    }
  });

  it('FR-018 emitir un enlace nuevo invalida el anterior', async () => {
    // El repositorio invalida el vigente y guarda el nuevo en la misma transacción (índice único
    // parcial de data-model.md); aquí, cada solicitud emite un token distinto por `emitir`.
    const { casoDeUso, tokens } = preparar(usuarioEn('ACTIVA'));

    await solicitar(casoDeUso);
    await solicitar(casoDeUso);

    expect(tokens.emitir).toHaveBeenCalledTimes(2);
    const [primero, segundo] = tokens.emitir.mock.calls.map(
      ([nuevo]) => (nuevo as { tokenHash: string }).tokenHash,
    );
    expect(primero).not.toBe(segundo);
  });

  it('Principio X si el correo no se encola la respuesta no cambia', async () => {
    const { casoDeUso, correo, auditoria } = preparar(usuarioEn('ACTIVA'));
    correo.encolar.mockResolvedValueOnce('NO_ENCOLADO');

    await expect(solicitar(casoDeUso)).resolves.toBeUndefined();
    expect(auditoria.registrar).toHaveBeenCalledWith(
      expect.objectContaining({ detalles: { correo: 'NO_ENCOLADO' } }),
    );
  });

  it('RB-12 audita RECUPERACION_SOLICITADA sin el token', async () => {
    for (const [caso, usuario] of Object.entries(CASOS)) {
      const { casoDeUso, correo, auditoria } = preparar(usuario);

      await solicitar(casoDeUso);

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
