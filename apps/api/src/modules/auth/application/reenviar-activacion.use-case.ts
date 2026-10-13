import { Inject, Injectable } from '@nestjs/common';
import { EstadoCuenta } from '@mercado/shared';
import type { ContextoPeticion } from '../../../common/contexto.js';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { TRANSACCIONES, type Transacciones } from '../../../database/transaction.js';
import { EnlacesActivacion, type Actor } from './enlaces-activacion.service.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/**
 * Reenvío del enlace de activación (FR-021a): solo mientras la cuenta está pendiente. El enlace
 * anterior queda invalidado en la misma transacción en que se guarda el nuevo.
 */
@Injectable()
export class ReenviarActivacionUseCase {
  constructor(
    @Inject(TRANSACCIONES) private readonly transacciones: Transacciones,
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    private readonly enlaces: EnlacesActivacion,
  ) {}

  async ejecutar(usuarioId: string, actor: Actor, ctx: ContextoPeticion): Promise<void> {
    const { usuario, token } = await this.transacciones.ejecutar(async (tx) => {
      const encontrado = await this.usuarios.buscarPorIdParaActualizar(usuarioId, tx);
      if (!encontrado) throw new ErrorDominio('NO_ENCONTRADO', 'No existe ese usuario.');
      if (encontrado.estado !== EstadoCuenta.PENDIENTE_ACTIVACION) {
        throw new ErrorDominio(
          'TRANSICION_INVALIDA',
          'Solo se puede reenviar el enlace de una cuenta pendiente de activación.',
        );
      }
      return { usuario: encontrado, token: await this.enlaces.emitir(encontrado, tx) };
    });

    await this.enlaces.enviar(usuario, token, 'ACTIVACION_REENVIADA', actor, ctx);
  }
}
