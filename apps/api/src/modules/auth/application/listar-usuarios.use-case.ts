import { Inject, Injectable } from '@nestjs/common';
import type { FiltroUsuariosInput } from '@mercado/shared';
import { sinContrasena, type UsuarioPublico } from '../domain/usuario.js';
import { USUARIOS_REPOSITORY, type UsuariosRepository } from './ports/usuarios.repository.js';

export interface PaginaUsuarios {
  items: UsuarioPublico[];
  total: number;
  page: number;
  pageSize: number;
}

/** Listado y búsqueda de usuarios para el admin (FR-025). */
@Injectable()
export class ListarUsuariosUseCase {
  constructor(@Inject(USUARIOS_REPOSITORY) private readonly usuarios: UsuariosRepository) {}

  async ejecutar(filtro: FiltroUsuariosInput): Promise<PaginaUsuarios> {
    const { items, total } = await this.usuarios.listar({
      texto: filtro.q,
      rol: filtro.role,
      estado: filtro.status,
      desplazamiento: (filtro.page - 1) * filtro.pageSize,
      limite: filtro.pageSize,
    });
    return {
      items: items.map(sinContrasena),
      total,
      page: filtro.page,
      pageSize: filtro.pageSize,
    };
  }
}
