import { Injectable } from '@nestjs/common';
import type { Rol, RolGestionable } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import type { DbTx } from '../../../database/transaction.js';

/** Lo que recibe una restricción: el usuario (ya bloqueado), su rol actual y el pedido. */
export interface DatosCambioRol {
  usuarioId: string;
  rolActual: Rol;
  rolNuevo: RolGestionable;
}

/** Regla incumplida: se responde 409 `OPERACION_NO_PERMITIDA` con `details.regla`. */
export interface ReglaIncumplida {
  regla: string;
  mensaje: string;
}

/**
 * Condición previa de otro módulo sobre el cambio de rol. Se ejecuta dentro de la transacción del
 * cambio de rol, con la fila del usuario ya bloqueada; devuelve null si el cambio puede seguir.
 */
export type RestriccionCambioRol = (
  datos: DatosCambioRol,
  tx: DbTx,
) => Promise<ReglaIncumplida | null>;

/**
 * Registro de restricciones del cambio de rol (research R2 de la 002). Otros módulos (p. ej. market,
 * FR-016) registran aquí sus comprobaciones al arrancar; auth las ejecuta sin conocer a esos módulos,
 * así la dependencia va en un solo sentido (otro módulo → auth) y no hay ciclos (principio II).
 *
 * No guarda estado de usuario: es configuración que cada instancia reconstruye al arrancar
 * (principio VI).
 */
@Injectable()
export class RegistroRestriccionesRol {
  private readonly restricciones = new Map<string, RestriccionCambioRol>();

  /** `nombre` identifica la restricción; registrar dos veces el mismo nombre es un error. */
  registrar(nombre: string, restriccion: RestriccionCambioRol): void {
    if (this.restricciones.has(nombre)) {
      throw new Error(`La restricción de cambio de rol "${nombre}" ya está registrada`);
    }
    this.restricciones.set(nombre, restriccion);
  }

  /**
   * Ejecuta las restricciones en orden de registro; la primera que falle lanza
   * `OPERACION_NO_PERMITIDA` con su regla y las siguientes no se ejecutan.
   */
  async comprobar(datos: DatosCambioRol, tx: DbTx): Promise<void> {
    for (const restriccion of this.restricciones.values()) {
      const incumplida = await restriccion(datos, tx);
      if (incumplida) {
        throw new ErrorDominio('OPERACION_NO_PERMITIDA', incumplida.mensaje, {
          regla: incumplida.regla,
        });
      }
    }
  }
}
