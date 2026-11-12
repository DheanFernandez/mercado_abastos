import { z } from 'zod';

// Ayudas de zod comunes a los esquemas de todas las specs (movidas desde auth/schemas.ts en la 002).
// Las longitudes se cuentan en caracteres (puntos de código), igual que char_length de PostgreSQL.

export const longitud = (texto: string) => [...texto].length;

/** Texto obligatorio con mensajes propios para "falta" y "no es texto". */
export const texto = (nombre: string) =>
  z.string({
    error: (issue) =>
      issue.input === undefined || issue.input === null
        ? `${nombre} es obligatorio.`
        : `${nombre} debe ser un texto.`,
  });

const CUERPO_INVALIDO = 'Los datos enviados no son válidos.';

/** Objeto que descarta campos desconocidos (p. ej. `role` en el registro, FR-006). */
export const objeto = <T extends z.ZodRawShape>(forma: T) =>
  z.object(forma, { error: CUERPO_INVALIDO });

/**
 * Objeto que rechaza campos desconocidos (p. ej. `password` en el alta por el admin, FR-021).
 * Los campos desconocidos se informan uno a uno en `aCamposDeError`.
 */
export const objetoEstricto = <T extends z.ZodRawShape>(forma: T) =>
  z.strictObject(forma, {
    error: (issue) => (issue.code === 'unrecognized_keys' ? undefined : CUERPO_INVALIDO),
  });

/**
 * Objeto de edición: rechaza campos no editables (p. ej. `email` en el perfil) y exige al menos uno.
 */
export const objetoEdicion = <T extends z.ZodRawShape>(forma: T) =>
  objetoEstricto(forma).refine(
    (valor) => Object.keys(valor).length > 0,
    'Indica al menos un dato a modificar.',
  );
