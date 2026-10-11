import type { CreadoVia, EstadoCuenta, Rol } from '@mercado/shared';

/** Cuenta de una persona en la plataforma (FR-001 a FR-003). */
export interface Usuario {
  id: string;
  /** Normalizado: sin espacios al inicio y al final y en minúsculas (FR-003). */
  email: string;
  nombre: string;
  telefono: string;
  rol: Rol;
  estado: EstadoCuenta;
  /** Hash argon2id en formato PHC; nulo hasta la activación (FR-039). */
  passwordHash: string | null;
  creadoVia: CreadoVia;
  creadoPor: string | null;
  creadoEn: Date;
  activadoEn: Date | null;
  contrasenaCambiadaEn: Date | null;
}

/** Usuario sin el hash de la contraseña: lo único que sale de los casos de uso de lectura (FR-025). */
export type UsuarioPublico = Omit<Usuario, 'passwordHash'>;

export function sinContrasena(usuario: Usuario): UsuarioPublico {
  const { passwordHash: _omitido, ...publico } = usuario;
  return publico;
}

/** Datos para insertar una cuenta nueva; el id y las fechas los pone la BD. */
export type NuevoUsuario = Pick<
  Usuario,
  'email' | 'nombre' | 'telefono' | 'rol' | 'estado' | 'passwordHash' | 'creadoVia' | 'creadoPor'
> & { activadoEn?: Date | null };
