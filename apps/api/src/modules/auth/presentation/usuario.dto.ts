import type { Usuario as UsuarioDto } from '@mercado/shared';
import type { Usuario } from '../domain/usuario.js';

/** Usuario tal como lo publica el contrato: nunca incluye el hash de la contraseña (FR-025). */
export function aUsuarioDto(usuario: Usuario): UsuarioDto {
  return {
    id: usuario.id,
    name: usuario.nombre,
    email: usuario.email,
    phone: usuario.telefono,
    role: usuario.rol,
    status: usuario.estado,
    createdAt: usuario.creadoEn.toISOString(),
    activatedAt: usuario.activadoEn?.toISOString() ?? null,
  };
}
