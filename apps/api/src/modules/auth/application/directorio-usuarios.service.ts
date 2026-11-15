import { Inject, Injectable } from '@nestjs/common';
import type { EstadoCuenta, Rol } from '@mercado/shared';
import type { DbTx } from '../../../database/transaction.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/** Lo que otro módulo necesita saber de un usuario para asociarlo a un recurso. */
export interface UsuarioParaAsociar {
  id: string;
  rol: Rol;
  estado: EstadoCuenta;
}

/** Datos visibles de un usuario en listados de otros módulos (p. ej. el plano del mercado). */
export interface ResumenUsuario {
  id: string;
  nombre: string;
  email: string;
  estado: EstadoCuenta;
}

/**
 * Puerta pública del módulo auth para otros módulos (research R2 de la 002, principio II): consultan
 * usuarios a través de este servicio y nunca leen la tabla `users`. Nunca expone el hash de la
 * contraseña.
 */
@Injectable()
export class DirectorioUsuarios {
  constructor(@Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository) {}

  /**
   * Bloquea la fila del usuario (`FOR UPDATE`) en la transacción `tx` del llamador, el mismo bloqueo
   * que usan el cambio de rol y la suspensión (001-R11b): así una asociación se serializa con ellos.
   */
  async bloquearParaAsociar(usuarioId: string, tx: DbTx): Promise<UsuarioParaAsociar | null> {
    const usuario = await this.usuarios.buscarPorIdParaActualizar(usuarioId, tx);
    return usuario ? { id: usuario.id, rol: usuario.rol, estado: usuario.estado } : null;
  }

  /** Resúmenes de varios usuarios en una sola consulta, indexados por id. */
  async resumenes(ids: readonly string[]): Promise<Map<string, ResumenUsuario>> {
    const unicos = [...new Set(ids)];
    if (unicos.length === 0) return new Map();
    const filas = await this.usuarios.buscarResumenes(unicos);
    return new Map(filas.map((fila) => [fila.id, fila]));
  }
}
