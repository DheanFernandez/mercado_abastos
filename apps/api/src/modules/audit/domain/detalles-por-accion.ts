import { ESTADOS_CUENTA, ROLES, type AccionAuditoria } from '@mercado/shared';
import { z } from 'zod';
import { EntradaAuditoriaInvalida } from './errores.js';
import { esClaveSecreta } from './sanear-detalles.js';

// Forma de `details` por acción (FR-035, data-model.md). Los objetos son estrictos: una clave no
// prevista (por ejemplo `password`) hace fallar el registro en vez de guardarse (FR-037).

const sesionId = z.uuid();
const correo = z.enum(['ENCOLADO', 'NO_ENCOLADO']);
const sesionesCerradas = z.number().int().min(0);
const motivo = z.string().min(5).max(500);
const rol = z.enum(ROLES);
const cambio = z.strictObject({ antes: z.string(), despues: z.string() });

export const DETALLES_POR_ACCION: Record<AccionAuditoria, z.ZodType> = {
  REGISTRO: z.strictObject({}),
  LOGIN_OK: z.strictObject({ sesionId: sesionId.optional() }),
  LOGIN_FALLIDO: z.strictObject({
    causa: z.enum(['CREDENCIALES', 'BLOQUEO', 'SUSPENDIDA', 'PENDIENTE']),
  }),
  LOGOUT: z.strictObject({ sesionId }),
  REFRESH_REUSO_DETECTADO: z.strictObject({ sesionId }),
  RECUPERACION_SOLICITADA: z.strictObject({ correo: correo.optional() }),
  RECUPERACION_USADA: z.strictObject({ sesionesCerradas: sesionesCerradas.optional() }),
  CONTRASENA_CAMBIADA: z.strictObject({
    causa: z.literal('CONTRASENA_ACTUAL').optional(),
    sesionesCerradas: sesionesCerradas.optional(),
  }),
  USUARIO_CREADO: z.strictObject({
    rol: rol.optional(),
    via: z.enum(['admin', 'seed']).optional(),
    correo: correo.optional(),
  }),
  ACTIVACION_ENVIADA: z.strictObject({ correo, enviadoA: z.email() }),
  ACTIVACION_REENVIADA: z.strictObject({ correo, enviadoA: z.email() }),
  CUENTA_ACTIVADA: z.strictObject({ sesionId: sesionId.optional() }),
  USUARIO_CORREGIDO: z.strictObject({
    cambios: z.partialRecord(z.enum(['name', 'phone', 'email']), cambio),
  }),
  ROL_CAMBIADO: z.strictObject({
    rolAnterior: rol,
    rolNuevo: rol,
    sesionesCerradas: sesionesCerradas.optional(),
  }),
  CUENTA_SUSPENDIDA: z.strictObject({ motivo, sesionesCerradas: sesionesCerradas.optional() }),
  CUENTA_REACTIVADA: z.strictObject({ motivo, estadoNuevo: z.enum(ESTADOS_CUENTA) }),
  ACCESO_DENEGADO: z.strictObject({
    metodo: z.string().min(1),
    ruta: z.string().min(1),
    rolesPermitidos: z.array(rol),
  }),
};

/** Rutas de todas las claves de secreto, a cualquier profundidad (p. ej. `cambios.name.token`). */
function clavesSecretas(valor: unknown, ruta: string[] = []): string[] {
  if (Array.isArray(valor))
    return valor.flatMap((item, i) => clavesSecretas(item, [...ruta, String(i)]));
  if (valor === null || typeof valor !== 'object') return [];
  return Object.entries(valor).flatMap(([clave, interno]) =>
    esClaveSecreta(clave)
      ? [[...ruta, clave].join('.')]
      : clavesSecretas(interno, [...ruta, clave]),
  );
}

/**
 * Comprueba `details` contra el esquema de su acción. Rechaza cualquier clave de secreto (FR-037).
 * Los mensajes de error nombran claves y nunca incluyen valores.
 */
export function validarDetalles(
  accion: AccionAuditoria,
  detalles: Record<string, unknown>,
): Record<string, unknown> {
  const secretas = clavesSecretas(detalles);
  if (secretas.length > 0) {
    throw new EntradaAuditoriaInvalida(
      `details de ${accion} contiene una clave de secreto: ${secretas.join(', ')}`,
    );
  }
  const resultado = DETALLES_POR_ACCION[accion].safeParse(detalles);
  if (!resultado.success) {
    const problemas = resultado.error.issues.map((issue) =>
      issue.code === 'unrecognized_keys'
        ? `claves no previstas: ${issue.keys.join(', ')}`
        : `${issue.path.join('.') || '(details)'}: ${issue.code}`,
    );
    throw new EntradaAuditoriaInvalida(`details de ${accion} no válido (${problemas.join('; ')})`);
  }
  return resultado.data as Record<string, unknown>;
}
