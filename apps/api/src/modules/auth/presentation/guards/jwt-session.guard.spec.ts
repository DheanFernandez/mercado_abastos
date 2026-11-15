import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../../../../common/http/app-exception.js';
import type { SesionConUsuario } from '../../application/ports/sesiones.repository.js';
import { Publico } from '../decorators/publico.decorator.js';
import { Roles } from '../decorators/roles.decorator.js';
import { JwtSessionGuard } from './jwt-session.guard.js';

class Controlador {
  @Publico()
  publica() {}

  @Roles('CLIENTE')
  privada() {}

  sinDecorador() {}
}

const AHORA = new Date('2026-10-11T12:00:00Z');
const CLAIMS = { usuarioId: 'u1', sesionId: 's1', rol: 'CLIENTE' as const };

function sesionEnBd(cambios: Partial<SesionConUsuario['sesion']> = {}): SesionConUsuario {
  return {
    sesion: {
      id: 's1',
      usuarioId: 'u1',
      creadaEn: new Date(AHORA.getTime() - 3_600_000),
      ultimaActividadEn: new Date(AHORA.getTime() - 30_000),
      inactividadSegundos: 604800,
      venceEn: new Date(AHORA.getTime() + 86_400_000),
      revocadaEn: null,
      motivoRevocacion: null,
      ...cambios,
    },
    usuario: { id: 'u1', rol: 'CLIENTE', estado: 'ACTIVA' },
  };
}

function preparar() {
  const tokens = { firmar: vi.fn(), verificar: vi.fn().mockResolvedValue(CLAIMS) };
  const cache = {
    consultar: vi.fn().mockResolvedValue('DESCONOCIDA'),
    marcar: vi.fn().mockResolvedValue(undefined),
    borrar: vi.fn(),
  };
  const sesiones = {
    buscarConUsuario: vi.fn().mockResolvedValue(sesionEnBd()),
    tocarActividad: vi.fn().mockResolvedValue(undefined),
    crear: vi.fn(),
    revocar: vi.fn(),
    revocarTodas: vi.fn(),
    buscarPorRefresh: vi.fn(),
    rotarRefresh: vi.fn(),
    registrarActividad: vi.fn(),
  };
  const guard = new JwtSessionGuard(new Reflector(), tokens, cache, sesiones, {
    ahora: () => AHORA,
  });
  return { guard, tokens, cache, sesiones };
}

function contexto(metodo: keyof Controlador, authorization?: string) {
  const req: Record<string, unknown> = {
    headers: authorization ? { authorization } : {},
  };
  const ctx = {
    getType: () => 'http',
    getHandler: () => Controlador.prototype[metodo],
    getClass: () => Controlador,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
  return { ctx, req };
}

async function codigoDeError(promesa: Promise<unknown>): Promise<string | undefined> {
  try {
    await promesa;
  } catch (error) {
    expect(error).toBeInstanceOf(AppException);
    return (error as AppException).codigo;
  }
  return undefined;
}

describe('JwtSessionGuard', () => {
  it('@Publico no exige token ni consulta nada (GET /health)', async () => {
    const { guard, tokens, sesiones } = preparar();

    await expect(guard.canActivate(contexto('publica').ctx)).resolves.toBe(true);
    expect(tokens.verificar).not.toHaveBeenCalled();
    expect(sesiones.buscarConUsuario).not.toHaveBeenCalled();
  });

  it('FR-030 sin token o con token inválido responde 401 NO_AUTENTICADO', async () => {
    const { guard, tokens } = preparar();

    expect(await codigoDeError(guard.canActivate(contexto('privada').ctx))).toBe('NO_AUTENTICADO');
    expect(await codigoDeError(guard.canActivate(contexto('privada', 'Basic abc').ctx))).toBe(
      'NO_AUTENTICADO',
    );
    tokens.verificar.mockResolvedValueOnce(null);
    expect(await codigoDeError(guard.canActivate(contexto('privada', 'Bearer malo').ctx))).toBe(
      'NO_AUTENTICADO',
    );
    // Una ruta sin decorador tampoco es pública.
    expect(await codigoDeError(guard.canActivate(contexto('sinDecorador').ctx))).toBe(
      'NO_AUTENTICADO',
    );
  });

  it('FR-016 sesión revocada responde 401', async () => {
    const { guard, sesiones } = preparar();
    sesiones.buscarConUsuario.mockResolvedValueOnce(
      sesionEnBd({ revocadaEn: AHORA, motivoRevocacion: 'LOGOUT' }),
    );

    expect(await codigoDeError(guard.canActivate(contexto('privada', 'Bearer t').ctx))).toBe(
      'SESION_INVALIDA',
    );

    sesiones.buscarConUsuario.mockResolvedValueOnce(null);
    expect(await codigoDeError(guard.canActivate(contexto('privada', 'Bearer t').ctx))).toBe(
      'SESION_INVALIDA',
    );

    const suspendido = sesionEnBd();
    suspendido.usuario.estado = 'SUSPENDIDA';
    sesiones.buscarConUsuario.mockResolvedValueOnce(suspendido);
    expect(await codigoDeError(guard.canActivate(contexto('privada', 'Bearer t').ctx))).toBe(
      'SESION_INVALIDA',
    );
  });

  it('con la marca de Redis presente no consulta PostgreSQL', async () => {
    const { guard, cache, sesiones } = preparar();
    cache.consultar.mockResolvedValueOnce('VALIDA');
    const { ctx, req } = contexto('privada', 'Bearer t');

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(sesiones.buscarConUsuario).not.toHaveBeenCalled();
    expect(req.usuario).toEqual({ id: 'u1', rol: 'CLIENTE', sesionId: 's1' });
  });

  it('Principio V si Redis falla consulta PostgreSQL, reescribe la marca y responde sin esperar a Redis', async () => {
    const { guard, cache, sesiones } = preparar();
    // La caché real responde DESCONOCIDA ante un error; marcar se queda colgada para siempre.
    cache.marcar.mockReturnValue(new Promise(() => {}));
    const { ctx, req } = contexto('privada', 'Bearer t');

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(sesiones.buscarConUsuario).toHaveBeenCalledWith('s1');
    expect(cache.marcar).toHaveBeenCalledWith('s1');
    expect(req.usuario).toEqual({ id: 'u1', rol: 'CLIENTE', sesionId: 's1' });
  });

  it('R2 actualiza last_activity_at como mucho una vez por minuto', async () => {
    const { guard, sesiones } = preparar();

    await guard.canActivate(contexto('privada', 'Bearer t').ctx);
    expect(sesiones.tocarActividad).not.toHaveBeenCalled();

    sesiones.buscarConUsuario.mockResolvedValueOnce(
      sesionEnBd({ ultimaActividadEn: new Date(AHORA.getTime() - 61_000) }),
    );
    await guard.canActivate(contexto('privada', 'Bearer t').ctx);
    expect(sesiones.tocarActividad).toHaveBeenCalledWith('s1', AHORA);
  });

  it('usa el rol guardado en la BD si difiere del token', async () => {
    const { guard, sesiones } = preparar();
    const cambiado = sesionEnBd();
    cambiado.usuario.rol = 'ADMIN';
    sesiones.buscarConUsuario.mockResolvedValueOnce(cambiado);
    const { ctx, req } = contexto('privada', 'Bearer t');

    await guard.canActivate(ctx);
    expect(req.usuario).toMatchObject({ rol: 'ADMIN' });
  });
});
