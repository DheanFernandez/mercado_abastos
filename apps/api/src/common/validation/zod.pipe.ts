import { Injectable, type PipeTransform } from '@nestjs/common';
import { aCamposDeError } from '@mercado/shared';
import type { z } from 'zod';
import { AppException } from '../http/app-exception.js';

/**
 * Valida y normaliza la entrada con un esquema de `@mercado/shared`. Si no es válida responde
 * 400 `VALIDACION` con `details.campos: [{ campo, mensaje }]` en español (FR-041).
 * Uso: `@Body(new ZodValidationPipe(registroSchema)) body: RegistroInput`.
 */
@Injectable()
export class ZodValidationPipe<T extends z.ZodType> implements PipeTransform<unknown, z.output<T>> {
  constructor(private readonly schema: T) {}

  transform(value: unknown): z.output<T> {
    const result = this.schema.safeParse(value);
    if (result.success) return result.data;
    throw new AppException('VALIDACION', 'Revisa los datos ingresados.', {
      details: { campos: aCamposDeError(result.error) },
    });
  }
}
