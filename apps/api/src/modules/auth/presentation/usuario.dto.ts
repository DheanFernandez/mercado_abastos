import type { Usuario as UsuarioDto, UsuarioDetalle as UsuarioDetalleDto } from '@mercado/shared';
import type { DetalleUsuario } from '../application/ver-usuario.use-case.js';
import type { UsuarioPublico } from '../domain/usuario.js';

/** Usuario tal como lo publica el contrato: nunca incluye el hash de la contraseña (FR-025). */
export function aUsuarioDto(usuario: UsuarioPublico): UsuarioDto {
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

export function aUsuarioDetalleDto({ usuario, historial }: DetalleUsuario): UsuarioDetalleDto {
  return {
    ...aUsuarioDto(usuario),
    historialEstado: historial.map((entrada) => ({
      accion: entrada.accion,
      motivo: entrada.motivo,
      adminId: entrada.adminId,
      fecha: entrada.fecha.toISOString(),
    })),
  };
}
