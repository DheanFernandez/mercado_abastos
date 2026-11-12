import { Inject, Injectable } from '@nestjs/common';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import type { EntradaHistorialEstado } from '../domain/historial-estado.js';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import {
  HISTORIAL_ESTADO_REPOSITORY,
  type HistorialEstadoRepository,
} from './ports/historial-estado.repository.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

export interface DetalleUsuario {
  usuario: UsuarioPublico;
  historial: EntradaHistorialEstado[];
}

/** Detalle de un usuario para el admin, con su historial de estado (FR-025, FR-026). */
@Injectable()
export class VerUsuarioUseCase {
  constructor(
    @Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository,
    @Inject(HISTORIAL_ESTADO_REPOSITORY) private readonly historial: HistorialEstadoRepository,
  ) {}

  async ejecutar(id: string): Promise<DetalleUsuario> {
    const usuario = await this.usuarios.buscarPorId(id);
    if (!usuario) throw new ErrorDominio('NO_ENCONTRADO', 'No existe ese usuario.');
    return {
      usuario: sinContrasena(usuario),
      historial: await this.historial.listarPorUsuario(id),
    };
  }
}
