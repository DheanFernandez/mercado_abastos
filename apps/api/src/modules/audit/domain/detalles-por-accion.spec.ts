import { ACCIONES_AUDITORIA } from '@mercado/shared';
import { DETALLES_POR_ACCION, validarDetalles } from './detalles-por-accion.js';
import { EntradaAuditoriaInvalida } from './entrada-auditoria.js';

const UUID = '0b5d8f0e-1d1c-4c63-9c55-1f5a7b9f1a11';

// Un ejemplo válido de details por acción (data-model.md, audit_log).
const VALIDOS = {
  REGISTRO: {},
  LOGIN_OK: { sesionId: UUID },
  LOGIN_FALLIDO: { causa: 'CREDENCIALES' },
  LOGOUT: { sesionId: UUID },
  REFRESH_REUSO_DETECTADO: { sesionId: UUID },
  RECUPERACION_SOLICITADA: { correo: 'ENCOLADO' },
  RECUPERACION_USADA: { sesionesCerradas: 2 },
  CONTRASENA_CAMBIADA: { causa: 'CONTRASENA_ACTUAL' },
  USUARIO_CREADO: { rol: 'COMERCIANTE', via: 'admin', correo: 'NO_ENCOLADO' },
  ACTIVACION_ENVIADA: { correo: 'ENCOLADO', enviadoA: 'ana@mail.com' },
  ACTIVACION_REENVIADA: { correo: 'ENCOLADO', enviadoA: 'ana@mail.com' },
  CUENTA_ACTIVADA: { sesionId: UUID },
  USUARIO_CORREGIDO: { cambios: { name: { antes: 'Ana', despues: 'Ana María' } } },
  ROL_CAMBIADO: { rolAnterior: 'COMERCIANTE', rolNuevo: 'ADMIN', sesionesCerradas: 1 },
  CUENTA_SUSPENDIDA: { motivo: 'Fraude reportado', sesionesCerradas: 3 },
  CUENTA_REACTIVADA: { motivo: 'Aclarado con el puesto', estadoNuevo: 'ACTIVA' },
  ACCESO_DENEGADO: { metodo: 'GET', ruta: '/api/v1/users', rolesPermitidos: ['ADMIN'] },
  // Spec 002 (research R10)
  SECTOR_CREADO: { nombre: 'Carnes' },
  SECTOR_EDITADO: { cambios: { name: { antes: 'Carnes', despues: 'Carnes y aves' } } },
  SECTOR_ELIMINADO: { nombre: 'Carnes' },
  PUESTO_CREADO: { codigo: 'C-01', sectorId: UUID, numero: '12' },
  PUESTO_EDITADO: { cambios: { number: { antes: '12', despues: '14' } } },
  PUESTO_ESTADO_CAMBIADO: {
    estadoAnterior: 'ACTIVO',
    estadoNuevo: 'SUSPENDIDO',
    motivo: 'Reclamo grave de un cliente',
    causa: 'ADMIN',
  },
  COMERCIANTE_ASOCIADO: { comercianteId: UUID },
  COMERCIANTE_REASIGNADO: {
    comercianteAnteriorId: UUID,
    comercianteNuevoId: '9d1f5a3c-2b4e-4f6a-8c7d-0e1f2a3b4c5d',
    motivo: 'Traspaso del puesto',
  },
  COMERCIANTE_DESASOCIADO: { comercianteAnteriorId: UUID, motivo: 'Dejó el mercado' },
  TIENDA_EDITADA: { cambios: { name: { antes: 'Puesto C-01', despues: 'Carnes Rosa' } } },
  TIENDA_ABIERTA: { causa: 'COMERCIANTE' },
  TIENDA_CERRADA: { causa: 'REASIGNACION' },
  // Spec 003 (research R7)
  CATEGORIA_CREADA: { nombre: 'Frutas' },
  CATEGORIA_RENOMBRADA: { antes: 'Fruta', despues: 'Frutas' },
  CATEGORIA_ACTIVADA: { nombre: 'Frutas' },
  CATEGORIA_DESACTIVADA: { nombre: 'Frutas' },
  CATEGORIA_EDITADA: { nombre: 'Frutas', campos: ['imagen', 'orden'] },
  PRODUCTO_CREADO: {
    puestoId: UUID,
    nombre: 'Plátano de seda',
    categoriaId: UUID,
    modoVenta: 'POR_KILO',
    precioCentimos: 350,
    stock: '10.000',
  },
  PRODUCTO_ACTUALIZADO: {
    puestoId: UUID,
    cambios: { priceCents: { antes: 350, despues: 380 } },
  },
  PRODUCTO_DESACTIVADO: { puestoId: UUID },
  PRODUCTO_ACTIVADO: { puestoId: UUID },
  STOCK_AJUSTADO: { puestoId: UUID, anterior: '10.000', nuevo: '8.500', motivo: 'merma' },
  IMAGEN_SUBIDA: {
    puestoId: UUID,
    productoId: UUID,
    ruta: `puestos/${UUID}/productos/${UUID}/${UUID}.webp`,
  },
  IMAGEN_QUITADA: { puestoId: UUID, ruta: `puestos/${UUID}/tienda/${UUID}.webp` },
  // Specs 005+006 (research R11)
  PEDIDO_CREADO: { totalCentimos: 688, subpedidos: 2, lineas: 3 },
  STOCK_DESCONTADO: {
    puestoId: UUID,
    pedidoId: UUID,
    subpedidoId: UUID,
    cantidad: '0.250',
    anterior: '10.000',
    nuevo: '9.750',
  },
  SUBPEDIDO_ACEPTADO: { pedidoId: UUID, puestoId: UUID },
  SUBPEDIDO_LISTO: { pedidoId: UUID, puestoId: UUID },
  SUBPEDIDO_ENTREGADO: { pedidoId: UUID, puestoId: UUID },
  SUBPEDIDO_RECHAZADO: { pedidoId: UUID, puestoId: UUID, motivo: 'Sin producto fresco' },
  PEDIDO_CANCELADO: { pedidoId: UUID, puestoId: UUID, pedidoCancelado: false },
  STOCK_DEVUELTO: {
    puestoId: UUID,
    pedidoId: UUID,
    subpedidoId: UUID,
    cantidad: '3.000',
    anterior: '2.000',
    nuevo: '5.000',
    causa: 'CANCELADO',
  },
  // Spec 008
  PAGO_PREFERENCIA_CREADA: { pedidoId: UUID, preferenciaId: '123-abc' },
  PAGO_PENDIENTE: { pedidoId: UUID, mpPaymentId: '1001', estado: 'pending' },
  PAGO_APROBADO: { pedidoId: UUID, mpPaymentId: '1001', montoCents: 3500 },
  PAGO_RECHAZADO: { pedidoId: UUID, mpPaymentId: '1001', estado: 'rejected' },
  PAGO_INCIDENCIA: {
    pedidoId: UUID,
    mpPaymentId: '1001',
    motivo: 'MONTO',
    esperadoCents: 3500,
    recibidoCents: 100,
  },
  PAGO_DUPLICADO: { pedidoId: UUID, mpPaymentId: '1002', reembolsoId: UUID },
  PAGO_TARDIO: { pedidoId: UUID, mpPaymentId: '1003', reembolsoId: UUID, causa: 'EXPIRADO' },
  PEDIDO_EXPIRADO: { pedidoId: UUID, via: 'BARRIDO', subpedidos: 2 },
  PEDIDO_CANCELADO_SIN_PAGO: { pedidoId: UUID, subpedidos: 2 },
  REEMBOLSO_SOLICITADO: { pedidoId: UUID, reembolsoId: UUID, tipo: 'SUBPEDIDO', montoCents: 1200 },
  REEMBOLSO_COMPLETADO: {
    pedidoId: UUID,
    reembolsoId: UUID,
    mpRefundId: '9001',
    estadoPago: 'REEMBOLSADO_PARCIAL',
  },
  REEMBOLSO_FALLIDO: { pedidoId: UUID, reembolsoId: UUID, codigoError: 'PROVEEDOR_NO_DISPONIBLE' },
  REEMBOLSO_REINTENTADO: { pedidoId: UUID, reembolsoId: UUID, intentos: 2 },
  WEBHOOK_FIRMA_INVALIDA: { motivo: 'FIRMA' },
  PEDIDO_TOMADO: { pedidoId: UUID, repartidorId: UUID },
  PEDIDO_LIBERADO: { pedidoId: UUID, repartidorId: UUID },
  SUBPEDIDO_RECOGIDO: { pedidoId: UUID, puestoId: UUID, repartidorId: UUID },
  LIQUIDACION_REGISTRADA: { pedidoId: UUID, puestoId: UUID, repartidorId: UUID, montoCents: 1200 },
  PEDIDO_ENTREGADO: { pedidoId: UUID, repartidorId: UUID, subpedidos: 2 },
  PIN_INCORRECTO: { pedidoId: UUID, intentos: 1 },
  ENTREGA_BLOQUEADA: { pedidoId: UUID, intentos: 5 },
  ENTREGA_DESBLOQUEADA: { pedidoId: UUID },
} as const;

// Detalles que deben rechazarse por su forma.
const INVALIDOS: [keyof typeof VALIDOS, Record<string, unknown>][] = [
  ['PAGO_APROBADO', { pedidoId: UUID, mpPaymentId: '1', montoCents: 1, token: 'x' }],
  ['PAGO_INCIDENCIA', { pedidoId: UUID, mpPaymentId: '1', motivo: 'OTRO' }],
  [
    'REEMBOLSO_SOLICITADO',
    { pedidoId: UUID, reembolsoId: UUID, tipo: 'SUBPEDIDO', montoCents: 1.5 },
  ],
  ['WEBHOOK_FIRMA_INVALIDA', { motivo: 'FIRMA', firma: 'abc' }],
  ['PEDIDO_ENTREGADO', { pedidoId: UUID, repartidorId: UUID, subpedidos: 2, pin: '1234' }],
  [
    'LIQUIDACION_REGISTRADA',
    { pedidoId: UUID, puestoId: UUID, repartidorId: UUID, montoCents: -1 },
  ],
  ['LOGIN_FALLIDO', {}],
  ['LOGIN_FALLIDO', { causa: 'OTRA' }],
  ['CUENTA_SUSPENDIDA', {}],
  ['CUENTA_SUSPENDIDA', { motivo: 'abc' }],
  ['CUENTA_REACTIVADA', { motivo: 'Aclarado con el puesto', estadoNuevo: 'BORRADA' }],
  ['ROL_CAMBIADO', { rolAnterior: 'COMERCIANTE' }],
  ['USUARIO_CORREGIDO', { cambios: { role: { antes: 'CLIENTE', despues: 'ADMIN' } } }],
  ['USUARIO_CORREGIDO', { cambios: { name: { antes: 'Ana' } } }],
  ['ACCESO_DENEGADO', { metodo: 'GET', ruta: '/api/v1/users' }],
  ['LOGIN_OK', { sesionId: 'no-es-uuid' }],
  ['REGISTRO', { cualquierCosa: 1 }],
  // Spec 002
  ['SECTOR_CREADO', {}],
  ['SECTOR_EDITADO', { cambios: { code: { antes: 'a', despues: 'b' } } }],
  ['PUESTO_CREADO', { codigo: 'C-01', sectorId: 'x', numero: '12' }],
  ['PUESTO_EDITADO', { cambios: { code: { antes: 'C-01', despues: 'C-02' } } }],
  ['PUESTO_ESTADO_CAMBIADO', { estadoAnterior: 'ACTIVO', estadoNuevo: 'CERRADO', causa: 'ADMIN' }],
  ['PUESTO_ESTADO_CAMBIADO', { estadoAnterior: 'ACTIVO', estadoNuevo: 'INACTIVO' }],
  ['COMERCIANTE_ASOCIADO', { comercianteId: UUID, extra: true }],
  ['COMERCIANTE_REASIGNADO', { comercianteAnteriorId: UUID, comercianteNuevoId: UUID }],
  ['COMERCIANTE_DESASOCIADO', { comercianteAnteriorId: UUID }],
  ['TIENDA_EDITADA', { cambios: { isOpen: { antes: false, despues: true } } }],
  ['TIENDA_ABIERTA', {}],
  ['TIENDA_CERRADA', { causa: 'OTRA' }],
  ['CATEGORIA_CREADA', {}],
  ['CATEGORIA_RENOMBRADA', { antes: 'Fruta' }],
  ['CATEGORIA_EDITADA', { nombre: 'Frutas', campos: [] }],
  ['CATEGORIA_EDITADA', { nombre: 'Frutas', campos: ['precio'] }],
  ['PEDIDO_CREADO', { totalCentimos: 10, subpedidos: 1, lineas: 1, codigo: 'AYM-0OIL11' }],
  ['PRODUCTO_CREADO', { puestoId: UUID, nombre: 'Papaya' }],
  ['PRODUCTO_CREADO', { ...VALIDOS.PRODUCTO_CREADO, modoVenta: 'POR_CAJA' }],
  ['PRODUCTO_CREADO', { ...VALIDOS.PRODUCTO_CREADO, stock: '10,5' }],
  ['PRODUCTO_ACTUALIZADO', { puestoId: UUID, cambios: { stock: { antes: '1', despues: '2' } } }],
  ['PRODUCTO_ACTUALIZADO', { puestoId: UUID, cambios: { priceCents: { antes: 350 } } }],
  ['PRODUCTO_ACTIVADO', {}],
  ['STOCK_AJUSTADO', { puestoId: UUID, anterior: '1.000', nuevo: '2.000', motivo: 'abc' }],
  ['STOCK_AJUSTADO', { puestoId: UUID, anterior: '1.000', nuevo: '-2', motivo: 'merma' }],
  // Specs 005+006: forma estricta y sin datos personales
  ['PEDIDO_CREADO', { totalCentimos: 0, subpedidos: 1, lineas: 1 }],
  ['PEDIDO_CREADO', { ...VALIDOS.PEDIDO_CREADO, nombreCliente: 'Ana' }],
  ['PEDIDO_CREADO', { totalCentimos: 10, subpedidos: 1 }],
  ['STOCK_DESCONTADO', { ...VALIDOS.STOCK_DESCONTADO, cantidad: '-1' }],
  ['STOCK_DESCONTADO', { ...VALIDOS.STOCK_DESCONTADO, subpedidoId: 'x' }],
  ['SUBPEDIDO_ACEPTADO', { pedidoId: UUID }],
  ['SUBPEDIDO_LISTO', { ...VALIDOS.SUBPEDIDO_LISTO, nombreCliente: 'Ana' }],
  ['SUBPEDIDO_ENTREGADO', { ...VALIDOS.SUBPEDIDO_ENTREGADO, telefono: '999' }],
  ['SUBPEDIDO_RECHAZADO', { pedidoId: UUID, puestoId: UUID, motivo: 'no' }],
  ['SUBPEDIDO_RECHAZADO', { pedidoId: UUID, puestoId: UUID }],
  ['PEDIDO_CANCELADO', { pedidoId: UUID, puestoId: UUID }],
  ['PEDIDO_CANCELADO', { ...VALIDOS.PEDIDO_CANCELADO, pedidoCancelado: 'si' }],
  ['STOCK_DEVUELTO', { ...VALIDOS.STOCK_DEVUELTO, causa: 'OTRA' }],
  ['STOCK_DEVUELTO', { ...VALIDOS.STOCK_DEVUELTO, cantidad: '1.2345' }],
  // FR-027: ni la dirección firmada ni su token se auditan
  ['IMAGEN_SUBIDA', { ...VALIDOS.IMAGEN_SUBIDA, uploadUrl: 'https://x/upload/sign/a?token=abc' }],
  ['IMAGEN_SUBIDA', { ...VALIDOS.IMAGEN_SUBIDA, token: 'abc' }],
  ['IMAGEN_SUBIDA', { ...VALIDOS.IMAGEN_SUBIDA, ruta: 'puestos/x.webp?token=abc' }],
  ['IMAGEN_QUITADA', { puestoId: UUID }],
  // ACCESO_DENEGADO: ni una mezcla de las dos variantes ni una causa desconocida.
  [
    'ACCESO_DENEGADO',
    { metodo: 'GET', ruta: '/x', rolesPermitidos: ['ADMIN'], causa: 'PUESTO_AJENO' },
  ],
  ['ACCESO_DENEGADO', { metodo: 'GET', ruta: '/x', causa: 'OTRA' }],
  // Spec 002, aclaración FR-026: textos de la petición sin recortar, o idPedido en la variante de rol.
  ['ACCESO_DENEGADO', { metodo: 'GET', ruta: `/${'x'.repeat(256)}`, rolesPermitidos: ['ADMIN'] }],
  [
    'ACCESO_DENEGADO',
    { metodo: 'GET', ruta: '/x', causa: 'PUESTO_AJENO', idPedido: 'y'.repeat(65) },
  ],
  ['ACCESO_DENEGADO', { metodo: 'GET', ruta: '/x', rolesPermitidos: ['ADMIN'], idPedido: 'y' }],
];

describe('details por acción', () => {
  it('FR-035 cada AccionAuditoria valida la forma de sus details (motivo, rolAnterior/rolNuevo, cambios antes/después, causa, email intentado, metodo/ruta)', () => {
    expect(Object.keys(DETALLES_POR_ACCION).sort()).toEqual([...ACCIONES_AUDITORIA].sort());
    for (const accion of ACCIONES_AUDITORIA) {
      expect(validarDetalles(accion, VALIDOS[accion]), accion).toEqual(VALIDOS[accion]);
    }
    for (const [accion, detalles] of INVALIDOS) {
      expect(
        () => validarDetalles(accion, detalles),
        `${accion} ${JSON.stringify(detalles)}`,
      ).toThrow(EntradaAuditoriaInvalida);
    }
  });

  it('RB-01 ACCESO_DENEGADO admite la variante de puesto ajeno de la spec 002', () => {
    const detalles = {
      metodo: 'PUT',
      ruta: `/api/v1/me/stalls/${UUID}/store`,
      causa: 'PUESTO_AJENO',
    };
    expect(validarDetalles('ACCESO_DENEGADO', detalles)).toEqual(detalles);
  });

  it('RB-01 FR-026 ACCESO_DENEGADO admite idPedido de hasta 64 caracteres y ruta de hasta 256', () => {
    const detalles = {
      metodo: 'GET',
      ruta: '/'.padEnd(256, 'x'),
      causa: 'PUESTO_AJENO',
      idPedido: 'x'.repeat(64),
    };
    expect(validarDetalles('ACCESO_DENEGADO', detalles)).toEqual(detalles);
  });

  it('FR-029 TIENDA_EDITADA guarda el horario anterior y el nuevo completos', () => {
    const semana = ['LUNES', 'MARTES', 'MIERCOLES', 'JUEVES', 'VIERNES', 'SABADO', 'DOMINGO'];
    const cerrado = semana.map((day) => ({ day, closed: true }));
    const lunes = [
      { day: 'LUNES', closed: false, opensAt: '06:00', closesAt: '14:00' },
      ...cerrado.slice(1),
    ];
    const detalles = { cambios: { hours: { antes: cerrado, despues: lunes } } };
    expect(validarDetalles('TIENDA_EDITADA', detalles)).toEqual(detalles);
    expect(() =>
      validarDetalles('TIENDA_EDITADA', {
        cambios: { hours: { antes: cerrado.slice(1), despues: lunes } },
      }),
    ).toThrow(EntradaAuditoriaInvalida);
  });

  it('FR-037 una clave de secreto en details se rechaza', () => {
    const secretos: [keyof typeof VALIDOS, Record<string, unknown>][] = [
      ['LOGIN_FALLIDO', { causa: 'CREDENCIALES', password: 'clave' }],
      ['LOGIN_OK', { sesionId: UUID, refreshToken: 'abc' }],
      ['ACCESO_DENEGADO', { ...VALIDOS.ACCESO_DENEGADO, Authorization: 'Bearer x' }],
      ['USUARIO_CORREGIDO', { cambios: { name: { antes: 'a', despues: 'b', token: 'x' } } }],
      ['RECUPERACION_SOLICITADA', { correo: 'ENCOLADO', cookie: '__Secure-mr_rt=abc' }],
    ];
    for (const [accion, detalles] of secretos) {
      const error = (() => {
        try {
          validarDetalles(accion, detalles);
        } catch (e) {
          return e as Error;
        }
      })();
      expect(error, accion).toBeInstanceOf(EntradaAuditoriaInvalida);
      expect(error!.message).toContain('secreto');
      // El mensaje nombra la clave pero nunca incluye el valor.
      expect(error!.message).not.toMatch(/clave"|abc|Bearer x|__Secure/);
    }
  });
});
