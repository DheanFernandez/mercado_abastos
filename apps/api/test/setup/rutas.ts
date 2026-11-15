import { RequestMethod } from '@nestjs/common';
import { METHOD_METADATA, PATH_METADATA } from '@nestjs/common/constants.js';
import { MetadataScanner, ModulesContainer, Reflector } from '@nestjs/core';
import { ES_PUBLICO } from '../../src/modules/auth/presentation/decorators/publico.decorator.js';
import { ROLES_PERMITIDOS } from '../../src/modules/auth/presentation/decorators/roles.decorator.js';
import type { AppPrueba } from './test-app.js';

export interface Ruta {
  /** "MÉTODO /ruta", con los parámetros como `{id}` (sin el prefijo /api/v1). */
  clave: string;
  publica: boolean;
  roles: unknown[] | undefined;
}

/** Recorre los controladores registrados con el contenedor de módulos y el Reflector de Nest. */
export function rutasRegistradas(t: AppPrueba): Ruta[] {
  const reflector = t.app.get(Reflector);
  const scanner = new MetadataScanner();
  const rutas: Ruta[] = [];
  for (const modulo of t.app.get(ModulesContainer).values()) {
    for (const { metatype } of modulo.controllers.values()) {
      if (!metatype || typeof metatype !== 'function') continue;
      const clase = metatype as new (...args: never[]) => object;
      const base = String(Reflect.getMetadata(PATH_METADATA, clase) ?? '');
      for (const nombre of scanner.getAllMethodNames(clase.prototype)) {
        const handler = (clase.prototype as Record<string, unknown>)[nombre] as object;
        const camino = Reflect.getMetadata(PATH_METADATA, handler) as string | undefined;
        if (camino === undefined) continue;
        const metodo = RequestMethod[Reflect.getMetadata(METHOD_METADATA, handler) as number];
        const completo = `/${[base, camino].filter((p) => p && p !== '/').join('/')}`
          .replace(/\/+/g, '/')
          .replace(/:(\w+)/g, '{$1}');
        rutas.push({
          clave: `${metodo} ${completo}`,
          publica:
            reflector.getAllAndOverride<boolean>(ES_PUBLICO, [handler as () => void, clase]) ===
            true,
          roles: reflector.getAllAndOverride<unknown[]>(ROLES_PERMITIDOS, [
            handler as () => void,
            clase,
          ]),
        });
      }
    }
  }
  return rutas;
}
