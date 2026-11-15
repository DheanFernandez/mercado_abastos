import { Inject, Injectable } from '@nestjs/common';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

/**
 * Perfil propio (H8, FR-028). Recibe el id de la sesión, nunca uno enviado por el cliente: un usuario
 * no puede leer el perfil de otro.
 */
@Injectable()
export class VerPerfilUseCase {
  constructor(@Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository) {}

  async ejecutar(usuarioId: string): Promise<UsuarioPublico> {
    const usuario = await this.usuarios.buscarPorId(usuarioId);
    if (!usuario) throw new ErrorDominio('NO_ENCONTRADO', 'No existe ese usuario.');
    return sinContrasena(usuario);
  }
}
