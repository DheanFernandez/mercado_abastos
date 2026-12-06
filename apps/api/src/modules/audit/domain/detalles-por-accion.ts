import {
  ESTADOS_CUENTA,
  MODOS_VENTA,
  PRECIO_MAXIMO_CENTIMOS,
  ESTADOS_PUESTO,
  horarioSchema,
  ROLES,
  type AccionAuditoria,
} from '@mercado/shared';
import { z } from 'zod';
import { MAX_ID_PEDIDO, MAX_RUTA_AUDITADA } from '../../../common/domain/texto-auditado.js';
import { EntradaAuditoriaInvalida } from './errores.js';
import { esClaveSecreta } from './sanear-detalles.js';

// Forma de `details` por acción (FR-035, data-model.md). Los objetos son estrictos: una clave no
// prevista (por ejemplo `password`) hace fallar el registro en vez de guardarse (FR-037).

const sesionId = z.uuid();
const correo = z.enum(['ENCOLADO', 'NO_ENCOLADO']);
const sesionesCerradas = z.number().int().min(0);
const motivo = z.string().min(5).max(500);
const rol = z.enum(ROLES);
const rutaAuditada = z.string().min(1).max(MAX_RUTA_AUDITADA);
const cambio = z.strictObject({ antes: z.string(), despues: z.string() });
// Spec 002: los textos opcionales pueden pasar de o a null (p. ej. la descripción).
const cambioNullable = z.strictObject({
  antes: z.string().nullable(),
  despues: z.string().nullable(),
});
const estadoPuesto = z.enum(ESTADOS_PUESTO);
const uuid = z.uuid();
// Spec 003: cantidades como texto decimal de hasta 3 decimales; precio como entero de céntimos.
const cantidad = z.string().regex(/^\d{1,7}(\.\d{1,3})?$/);
const nombreCatalogo = z.string().min(2).max(80);
// Ruta pública relativa del objeto: nunca una URL firmada (sin `?`, `:` ni `//`, FR-027).
const rutaImagen = z
  .string()
  .min(1)
  .max(200)
  .regex(/^[A-Za-z0-9/._-]+$/)
  .refine((r) => !r.includes('//'));
// Spec 008: identificadores del proveedor (texto corto), estados y montos en céntimos.
const idProveedor = z.string().min(1).max(100);
const estadoProveedor = z.string().min(1).max(30);
const centimos = z.number().int().min(0);
const cambioProducto = z.strictObject({
  antes: z.union([z.string(), z.number(), z.null()]),
  despues: z.union([z.string(), z.number(), z.null()]),
});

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
  // Dos variantes (research R4): rol no permitido (001) o puesto ajeno o inexistente (002, RB-01).
  // `ruta` e `idPedido` vienen de la petición y llegan ya recortados (spec 002, aclaración FR-026).
  ACCESO_DENEGADO: z.union([
    z.strictObject({
      metodo: z.string().min(1),
      ruta: rutaAuditada,
      rolesPermitidos: z.array(rol),
    }),
    z.strictObject({
      metodo: z.string().min(1),
      ruta: rutaAuditada,
      causa: z.literal('PUESTO_AJENO'),
      // Solo si el id pedido no es un UUID (entidadId es entonces ID_NO_VALIDO).
      idPedido: z.string().max(MAX_ID_PEDIDO).optional(),
    }),
  ]),
  // Spec 002 (research R10)
  SECTOR_CREADO: z.strictObject({ nombre: z.string().min(1) }),
  SECTOR_EDITADO: z.strictObject({
    cambios: z.partialRecord(z.enum(['name', 'description']), cambioNullable),
  }),
  SECTOR_ELIMINADO: z.strictObject({ nombre: z.string().min(1) }),
  PUESTO_CREADO: z.strictObject({
    codigo: z.string().min(1),
    sectorId: uuid,
    numero: z.string().min(1),
  }),
  PUESTO_EDITADO: z.strictObject({
    cambios: z.partialRecord(z.enum(['sectorId', 'number']), cambio),
  }),
  PUESTO_ESTADO_CAMBIADO: z.strictObject({
    estadoAnterior: estadoPuesto,
    estadoNuevo: estadoPuesto,
    motivo: motivo.optional(),
    causa: z.enum(['ADMIN', 'DESASOCIACION']),
  }),
  COMERCIANTE_ASOCIADO: z.strictObject({ comercianteId: uuid }),
  COMERCIANTE_REASIGNADO: z.strictObject({
    comercianteAnteriorId: uuid,
    comercianteNuevoId: uuid,
    motivo,
  }),
  COMERCIANTE_DESASOCIADO: z.strictObject({ comercianteAnteriorId: uuid, motivo }),
  TIENDA_EDITADA: z.strictObject({
    cambios: z.strictObject({
      name: cambio.optional(),
      description: cambioNullable.optional(),
      hours: z.strictObject({ antes: horarioSchema, despues: horarioSchema }).optional(),
    }),
  }),
  TIENDA_ABIERTA: z.strictObject({ causa: z.literal('COMERCIANTE') }),
  TIENDA_CERRADA: z.strictObject({
    causa: z.enum([
      'COMERCIANTE',
      'PUESTO_INACTIVO',
      'PUESTO_SUSPENDIDO',
      'DESASOCIACION',
      'REASIGNACION',
    ]),
  }),
  // Spec 003 (research R7)
  CATEGORIA_CREADA: z.strictObject({ nombre: z.string().min(2).max(50) }),
  CATEGORIA_RENOMBRADA: z.strictObject({
    antes: z.string().min(2).max(50),
    despues: z.string().min(2).max(50),
  }),
  CATEGORIA_ACTIVADA: z.strictObject({ nombre: z.string().min(2).max(50) }),
  CATEGORIA_DESACTIVADA: z.strictObject({ nombre: z.string().min(2).max(50) }),
  // Spec 011: edición de imagen, orden o slug (solo los nombres de los campos cambiados).
  CATEGORIA_EDITADA: z.strictObject({
    nombre: z.string().min(2).max(50),
    campos: z
      .array(z.enum(['imagen', 'orden', 'slug']))
      .min(1)
      .max(3),
  }),
  PRODUCTO_CREADO: z.strictObject({
    puestoId: uuid,
    nombre: nombreCatalogo,
    categoriaId: uuid,
    modoVenta: z.enum(MODOS_VENTA),
    precioCentimos: z.number().int().min(1).max(PRECIO_MAXIMO_CENTIMOS),
    stock: cantidad,
  }),
  PRODUCTO_ACTUALIZADO: z.strictObject({
    puestoId: uuid,
    cambios: z.partialRecord(
      z.enum([
        'name',
        'description',
        'categoryId',
        'presentation',
        'priceCents',
        'imagenPrincipal',
      ]),
      cambioProducto,
    ),
  }),
  PRODUCTO_DESACTIVADO: z.strictObject({ puestoId: uuid }),
  PRODUCTO_ACTIVADO: z.strictObject({ puestoId: uuid }),
  STOCK_AJUSTADO: z.strictObject({
    puestoId: uuid,
    anterior: cantidad,
    nuevo: cantidad,
    motivo: z.string().min(5).max(200),
  }),
  IMAGEN_SUBIDA: z.strictObject({ puestoId: uuid, productoId: uuid.optional(), ruta: rutaImagen }),
  IMAGEN_QUITADA: z.strictObject({ puestoId: uuid, productoId: uuid.optional(), ruta: rutaImagen }),
  // Specs 005+006 (research R11). Solo ids y cifras: ningún dato personal.
  PEDIDO_CREADO: z.strictObject({
    totalCentimos: z.number().int().min(1),
    subpedidos: z.number().int().min(1),
    lineas: z.number().int().min(1),
    // Spec 011: código legible del pedido (AYM-XXXXXX).
    codigo: z
      .string()
      .regex(/^AYM-[2-9A-HJKMNP-TV-Z]{6}$/)
      .optional(),
  }),
  STOCK_DESCONTADO: z.strictObject({
    puestoId: uuid,
    pedidoId: uuid,
    subpedidoId: uuid,
    cantidad,
    anterior: cantidad,
    nuevo: cantidad,
  }),
  SUBPEDIDO_ACEPTADO: z.strictObject({ pedidoId: uuid, puestoId: uuid }),
  SUBPEDIDO_LISTO: z.strictObject({ pedidoId: uuid, puestoId: uuid }),
  SUBPEDIDO_ENTREGADO: z.strictObject({ pedidoId: uuid, puestoId: uuid }),
  SUBPEDIDO_RECHAZADO: z.strictObject({
    pedidoId: uuid,
    puestoId: uuid,
    motivo: z.string().min(5).max(200),
  }),
  PEDIDO_CANCELADO: z.strictObject({
    pedidoId: uuid,
    puestoId: uuid,
    pedidoCancelado: z.boolean(),
  }),
  STOCK_DEVUELTO: z.strictObject({
    puestoId: uuid,
    pedidoId: uuid,
    subpedidoId: uuid,
    cantidad,
    anterior: cantidad,
    nuevo: cantidad,
    causa: z.enum(['CANCELADO', 'RECHAZADO']),
  }),
  // Spec 008 (pago con Mercado Pago). Solo ids, montos en céntimos, estados y códigos: nunca token, secreto ni firma.
  PAGO_PREFERENCIA_CREADA: z.strictObject({ pedidoId: uuid, preferenciaId: idProveedor }),
  PAGO_PENDIENTE: z.strictObject({
    pedidoId: uuid,
    mpPaymentId: idProveedor,
    estado: estadoProveedor,
  }),
  PAGO_APROBADO: z.strictObject({ pedidoId: uuid, mpPaymentId: idProveedor, montoCents: centimos }),
  PAGO_RECHAZADO: z.strictObject({
    pedidoId: uuid,
    mpPaymentId: idProveedor,
    estado: estadoProveedor,
  }),
  PAGO_INCIDENCIA: z.strictObject({
    pedidoId: uuid.nullable(),
    mpPaymentId: idProveedor,
    motivo: z.enum(['MONTO', 'MONEDA', 'REFERENCIA', 'SIN_COBRO']),
    esperadoCents: centimos.optional(),
    recibidoCents: centimos.optional(),
  }),
  PAGO_DUPLICADO: z.strictObject({ pedidoId: uuid, mpPaymentId: idProveedor, reembolsoId: uuid }),
  PAGO_TARDIO: z.strictObject({
    pedidoId: uuid,
    mpPaymentId: idProveedor,
    reembolsoId: uuid,
    causa: z.enum(['EXPIRADO', 'VENCIDO_AL_APROBAR']),
  }),
  PEDIDO_EXPIRADO: z.strictObject({
    pedidoId: uuid,
    via: z.enum(['BARRIDO', 'PEREZOSA']),
    subpedidos: z.number().int().min(0),
  }),
  PEDIDO_CANCELADO_SIN_PAGO: z.strictObject({
    pedidoId: uuid,
    subpedidos: z.number().int().min(0),
  }),
  REEMBOLSO_SOLICITADO: z.strictObject({
    pedidoId: uuid,
    reembolsoId: uuid,
    tipo: z.enum(['SUBPEDIDO', 'ENVIO', 'TOTAL', 'DUPLICADO']),
    montoCents: centimos,
  }),
  REEMBOLSO_COMPLETADO: z.strictObject({
    pedidoId: uuid,
    reembolsoId: uuid,
    mpRefundId: idProveedor,
    estadoPago: z.string().min(1).max(30),
  }),
  REEMBOLSO_FALLIDO: z.strictObject({
    pedidoId: uuid,
    reembolsoId: uuid,
    codigoError: z.string().min(1).max(60),
  }),
  REEMBOLSO_REINTENTADO: z.strictObject({
    pedidoId: uuid,
    reembolsoId: uuid,
    intentos: z.number().int().min(0),
  }),
  WEBHOOK_FIRMA_INVALIDA: z.strictObject({ motivo: z.enum(['CABECERAS', 'FIRMA', 'TS_ANTIGUO']) }),
  // Spec 009 (repartidor, liquidación y entrega con PIN). Nunca incluyen el PIN ni datos del cliente.
  PEDIDO_TOMADO: z.strictObject({ pedidoId: uuid, repartidorId: uuid }),
  PEDIDO_LIBERADO: z.strictObject({ pedidoId: uuid, repartidorId: uuid }),
  SUBPEDIDO_RECOGIDO: z.strictObject({ pedidoId: uuid, puestoId: uuid, repartidorId: uuid }),
  LIQUIDACION_REGISTRADA: z.strictObject({
    pedidoId: uuid,
    puestoId: uuid,
    repartidorId: uuid,
    montoCents: centimos,
  }),
  PEDIDO_ENTREGADO: z.strictObject({
    pedidoId: uuid,
    repartidorId: uuid,
    subpedidos: z.number().int().min(1),
  }),
  PIN_INCORRECTO: z.strictObject({ pedidoId: uuid, intentos: z.number().int().min(1) }),
  ENTREGA_BLOQUEADA: z.strictObject({ pedidoId: uuid, intentos: z.number().int().min(1) }),
  ENTREGA_DESBLOQUEADA: z.strictObject({ pedidoId: uuid }),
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
