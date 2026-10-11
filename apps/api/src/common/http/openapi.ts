import type { SchemaObject } from '@nestjs/swagger';
import { z } from 'zod';

/** Esquema OpenAPI 3.0 de la entrada de un esquema zod de `@mercado/shared` (research R8). */
export function esquemaOpenApi(schema: z.ZodType): SchemaObject {
  return z.toJSONSchema(schema, {
    io: 'input',
    target: 'openapi-3.0',
    unrepresentable: 'any',
  }) as SchemaObject;
}

/** Forma uniforme de los errores (ADR-004), para documentar las respuestas en Swagger. */
export const ESQUEMA_ERROR: SchemaObject = {
  type: 'object',
  required: ['statusCode', 'code', 'message'],
  properties: {
    statusCode: { type: 'integer' },
    code: { type: 'string' },
    message: { type: 'string' },
    details: { type: 'object', additionalProperties: true },
  },
};

export const ESQUEMA_USUARIO: SchemaObject = {
  type: 'object',
  required: ['id', 'name', 'email', 'phone', 'role', 'status', 'createdAt'],
  properties: {
    id: { type: 'string', format: 'uuid' },
    name: { type: 'string' },
    email: { type: 'string' },
    phone: { type: 'string' },
    role: { type: 'string', enum: ['CLIENTE', 'COMERCIANTE', 'REPARTIDOR', 'ADMIN'] },
    status: { type: 'string', enum: ['PENDIENTE_ACTIVACION', 'ACTIVA', 'SUSPENDIDA'] },
    createdAt: { type: 'string', format: 'date-time' },
    activatedAt: { type: 'string', format: 'date-time', nullable: true },
  },
};

export const ESQUEMA_SESION: SchemaObject = {
  type: 'object',
  required: ['accessToken', 'expiresIn', 'user'],
  properties: {
    accessToken: { type: 'string', description: 'JWT de 15 min; guardar solo en memoria' },
    expiresIn: { type: 'integer', description: 'Segundos de validez del access token' },
    user: ESQUEMA_USUARIO,
  },
};
