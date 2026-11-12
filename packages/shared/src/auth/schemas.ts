import { z } from 'zod';
import { ESTADOS_CUENTA, ROLES, ROLES_GESTIONABLES } from './enums.js';

// Reglas de FR-005 y data-model.md. Todos los mensajes están en español y nombran el campo (FR-041).
// Las longitudes se cuentan en caracteres (puntos de código), igual que char_length de PostgreSQL.

const longitud = (texto: string) => [...texto].length;

/** Texto obligatorio con mensajes propios para "falta" y "no es texto". */
const texto = (nombre: string) =>
  z.string({
    error: (issue) =>
      issue.input === undefined || issue.input === null
        ? `${nombre} es obligatorio.`
        : `${nombre} debe ser un texto.`,
  });

export const emailSchema = texto('El email')
  .trim()
  .toLowerCase()
  .pipe(
    z
      .email({ error: 'El email no tiene un formato válido.' })
      .max(254, 'El email no puede tener más de 254 caracteres.'),
  );

export const nombreSchema = texto('El nombre')
  .trim()
  .refine(
    (valor) => longitud(valor) >= 2 && longitud(valor) <= 100,
    'El nombre debe tener entre 2 y 100 caracteres.',
  );

/** Móvil peruano: 9 dígitos que empiezan por 9. Se aceptan espacios en la entrada y se eliminan. */
export const telefonoSchema = texto('El teléfono')
  .transform((valor) => valor.replace(/\s+/g, ''))
  .pipe(z.string().regex(/^9\d{8}$/, 'El teléfono debe tener 9 dígitos y empezar por 9.'));

/** Contraseña nueva: 8 a 128 caracteres; admite espacios, tildes y emojis, y no se recorta. */
export const contrasenaSchema = texto('La contraseña')
  .refine((valor) => longitud(valor) >= 8, 'La contraseña debe tener al menos 8 caracteres.')
  .refine((valor) => longitud(valor) <= 128, 'La contraseña no puede tener más de 128 caracteres.');

/** Contraseña ya existente (login, contraseña actual): solo se exige que no esté vacía. */
const contrasenaExistente = (nombre: string) =>
  texto(nombre)
    .refine((valor) => valor.length > 0, `${nombre} es obligatoria.`)
    .refine((valor) => longitud(valor) <= 128, `${nombre} no puede tener más de 128 caracteres.`);

/** Token de un solo uso del enlace: 32 bytes en base64url (43 caracteres). */
export const tokenSchema = texto('El enlace').regex(
  /^[A-Za-z0-9_-]{43}$/,
  'El enlace no es válido. Pide uno nuevo.',
);

export const motivoTextoSchema = texto('El motivo')
  .trim()
  .refine(
    (valor) => longitud(valor) >= 5 && longitud(valor) <= 500,
    'El motivo debe tener entre 5 y 500 caracteres.',
  );

export const rolGestionableSchema = z.enum(ROLES_GESTIONABLES, {
  error: 'El rol debe ser COMERCIANTE, REPARTIDOR o ADMIN.',
});

const CUERPO_INVALIDO = 'Los datos enviados no son válidos.';

/** Objeto que descarta campos desconocidos (p. ej. `role` en el registro, FR-006). */
const objeto = <T extends z.ZodRawShape>(forma: T) => z.object(forma, { error: CUERPO_INVALIDO });

/**
 * Objeto que rechaza campos desconocidos (p. ej. `password` en el alta por el admin, FR-021).
 * Los campos desconocidos se informan uno a uno en `aCamposDeError`.
 */
const objetoEstricto = <T extends z.ZodRawShape>(forma: T) =>
  z.strictObject(forma, {
    error: (issue) => (issue.code === 'unrecognized_keys' ? undefined : CUERPO_INVALIDO),
  });

/**
 * Objeto de edición: rechaza campos no editables (p. ej. `email` en el perfil) y exige al menos uno.
 */
const objetoEdicion = <T extends z.ZodRawShape>(forma: T) =>
  objetoEstricto(forma).refine(
    (valor) => Object.keys(valor).length > 0,
    'Indica al menos un dato a modificar.',
  );

export const registroSchema = objeto({
  name: nombreSchema,
  email: emailSchema,
  phone: telefonoSchema,
  password: contrasenaSchema,
});

export const loginSchema = objeto({
  email: emailSchema,
  password: contrasenaExistente('La contraseña'),
});

export const olvideSchema = objeto({ email: emailSchema });

export const restablecerSchema = objeto({ token: tokenSchema, password: contrasenaSchema });

export const activarSchema = objeto({ token: tokenSchema, password: contrasenaSchema });

export const perfilSchema = objetoEdicion({
  name: nombreSchema.optional(),
  phone: telefonoSchema.optional(),
});

export const cambioContrasenaSchema = objeto({
  currentPassword: contrasenaExistente('La contraseña actual'),
  newPassword: contrasenaSchema,
});

/** El admin nunca fija la contraseña (FR-021): un campo `password` (o cualquier otro) se rechaza. */
export const altaUsuarioSchema = objetoEstricto({
  name: nombreSchema,
  email: emailSchema,
  phone: telefonoSchema,
  role: rolGestionableSchema,
});

export const correccionUsuarioSchema = objetoEdicion({
  name: nombreSchema.optional(),
  phone: telefonoSchema.optional(),
  email: emailSchema.optional(),
});

export const cambioRolSchema = objeto({ role: rolGestionableSchema });

export const motivoSchema = objeto({ reason: motivoTextoSchema });

/** Filtros de GET /users (query string: todo llega como texto). */
export const filtroUsuariosSchema = objeto({
  q: z
    .string({ error: 'La búsqueda debe ser un texto.' })
    .trim()
    .max(100, 'La búsqueda no puede tener más de 100 caracteres.')
    .optional()
    .transform((valor) => (valor === '' ? undefined : valor)),
  role: z.enum(ROLES, { error: 'El rol no es válido.' }).optional(),
  status: z.enum(ESTADOS_CUENTA, { error: 'El estado no es válido.' }).optional(),
  page: z.coerce
    .number({ error: 'La página debe ser un número.' })
    .int('La página debe ser un número entero.')
    .min(1, 'La página debe ser 1 o mayor.')
    .default(1),
  pageSize: z.coerce
    .number({ error: 'El tamaño de página debe ser un número.' })
    .int('El tamaño de página debe ser un número entero.')
    .min(1, 'El tamaño de página debe estar entre 1 y 50.')
    .max(50, 'El tamaño de página debe estar entre 1 y 50.')
    .default(20),
});

export type RegistroInput = z.output<typeof registroSchema>;
export type LoginInput = z.output<typeof loginSchema>;
export type OlvideInput = z.output<typeof olvideSchema>;
export type RestablecerInput = z.output<typeof restablecerSchema>;
export type ActivarInput = z.output<typeof activarSchema>;
export type PerfilInput = z.output<typeof perfilSchema>;
export type CambioContrasenaInput = z.output<typeof cambioContrasenaSchema>;
export type AltaUsuarioInput = z.output<typeof altaUsuarioSchema>;
export type CorreccionUsuarioInput = z.output<typeof correccionUsuarioSchema>;
export type CambioRolInput = z.output<typeof cambioRolSchema>;
export type MotivoInput = z.output<typeof motivoSchema>;
export type FiltroUsuariosInput = z.output<typeof filtroUsuariosSchema>;
