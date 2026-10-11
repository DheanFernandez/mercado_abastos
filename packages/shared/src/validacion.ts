import type { z } from 'zod';
import type { CampoInvalido } from './errors.js';

/** Campo que se informa cuando el problema es el cuerpo entero (p. ej. no es un objeto). */
export const CAMPO_CUERPO = 'cuerpo';

/**
 * Convierte un error de zod en la lista `details.campos` de un error `VALIDACION` (FR-041):
 * un elemento por campo, con el primer mensaje de ese campo.
 */
export function aCamposDeError(error: z.ZodError): CampoInvalido[] {
  const campos = new Map<string, string>();
  for (const issue of error.issues) {
    if (issue.code === 'unrecognized_keys') {
      for (const clave of issue.keys) {
        const campo = [...issue.path, clave].join('.');
        if (!campos.has(campo)) campos.set(campo, `El campo ${clave} no se puede modificar.`);
      }
      continue;
    }
    const campo = issue.path.length > 0 ? issue.path.join('.') : CAMPO_CUERPO;
    if (!campos.has(campo)) campos.set(campo, issue.message);
  }
  return Array.from(campos, ([campo, mensaje]) => ({ campo, mensaje }));
}
