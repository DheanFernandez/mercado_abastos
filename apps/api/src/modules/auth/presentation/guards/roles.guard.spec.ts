import type { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { AppException } from '../../../../common/http/app-exception.js';
import { TODOS_LOS_ROLES } from '../../domain/rol.js';
import { Publico } from '../decorators/publico.decorator.js';
import { Roles } from '../decorators/roles.decorator.js';
import { AccesoDenegadoException, RolesGuard } from './roles.guard.js';

@Roles('ADMIN')
class SoloAdmin {
  listar() {}

  @Roles(...TODOS_LOS_ROLES)
  cualquiera() {}
}

class Mixto {
  @Publico()
  publica() {}

  sinDecorador() {}
}

function contexto(clase: object, metodo: string, rol?: string) {
  const req = {
    method: 'GET',
    originalUrl: '/api/v1/users?page=2',
    usuario: rol ? { id: 'u1', rol, sesionId: 's1' } : undefined,
  };
  return {
    getType: () => 'http',
    getHandler: () => (clase as { prototype: Record<string, unknown> }).prototype[metodo],
    getClass: () => clase,
    switchToHttp: () => ({ getRequest: () => req }),
  } as unknown as ExecutionContext;
}

function error(fn: () => unknown): AppException {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(AppException);
    return e as AppException;
  }
  throw new Error('se esperaba un error');
}

describe('RolesGuard', () => {
  const guard = new RolesGuard(new Reflector());

  it('FR-030 un rol permitido pasa (también con @Roles en la clase)', () => {
    expect(guard.canActivate(contexto(SoloAdmin, 'listar', 'ADMIN'))).toBe(true);
    for (const rol of TODOS_LOS_ROLES) {
      expect(guard.canActivate(contexto(SoloAdmin, 'cualquiera', rol))).toBe(true);
    }
    expect(guard.canActivate(contexto(Mixto, 'publica'))).toBe(true);
  });

  it('FR-030 rol no permitido responde 403 ACCESO_DENEGADO', () => {
    for (const rol of ['CLIENTE', 'COMERCIANTE', 'REPARTIDOR']) {
      const e = error(() => guard.canActivate(contexto(SoloAdmin, 'listar', rol)));
      expect(e.codigo).toBe('ACCESO_DENEGADO');
      expect(e.statusCode).toBe(403);
      // Datos para auditar el intento (fase 4), fuera del cuerpo de la respuesta.
      expect(e).toBeInstanceOf(AccesoDenegadoException);
      expect(e).toMatchObject({ metodo: 'GET', ruta: '/api/v1/users', rolesPermitidos: ['ADMIN'] });
      expect(e.details).toBeUndefined();
    }
  });

  it('FR-030 una ruta sin @Publico ni @Roles se deniega por defecto', () => {
    for (const rol of TODOS_LOS_ROLES) {
      const e = error(() => guard.canActivate(contexto(Mixto, 'sinDecorador', rol)));
      expect(e.codigo).toBe('ACCESO_DENEGADO');
      expect(e).toMatchObject({ rolesPermitidos: [] });
    }
  });

  it('FR-030 sin usuario autenticado en una ruta protegida responde 401', () => {
    expect(error(() => guard.canActivate(contexto(SoloAdmin, 'listar'))).codigo).toBe(
      'NO_AUTENTICADO',
    );
  });
});
