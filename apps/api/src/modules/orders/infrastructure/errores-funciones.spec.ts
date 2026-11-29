import { describe, expect, it } from 'vitest';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { traducirErrorFuncion } from './errores-funciones.js';

const raise = (message: string, detail?: unknown, code = 'P0001') => ({
  code,
  message,
  detail: detail === undefined ? undefined : JSON.stringify(detail),
});

describe('traducirErrorFuncion (research R12)', () => {
  it('FR-002 FR-003 spec 009: asignación y entrega se traducen a sus códigos estables', () => {
    expect(traducirErrorFuncion(raise('PEDIDO_YA_ASIGNADO', {}))).toMatchObject({
      codigo: 'PEDIDO_YA_ASIGNADO',
    });
    expect(traducirErrorFuncion(raise('LIMITE_ENTREGAS_ACTIVAS', { maximo: 3 }))).toMatchObject({
      codigo: 'LIMITE_ENTREGAS_ACTIVAS',
      details: { maximo: 3 },
    });
    expect(traducirErrorFuncion(raise('ENTREGA_NO_LISTA', { pendientes: 1 }))).toMatchObject({
      codigo: 'ENTREGA_NO_LISTA',
    });
    expect(
      traducirErrorFuncion(raise('OPERACION_NO_PERMITIDA', { regla: 'YA_RECOGIDO' })),
    ).toMatchObject({ codigo: 'OPERACION_NO_PERMITIDA', details: { regla: 'YA_RECOGIDO' } });
  });

  it('FR-013 STOCK_INSUFICIENTE conserva la lista de productos', () => {
    const productos = [
      { productId: 'p1', nombre: 'Palta', solicitado: '13.000', disponible: '12.000' },
    ];
    const e = traducirErrorFuncion(raise('STOCK_INSUFICIENTE', { productos }));
    expect(e).toBeInstanceOf(ErrorDominio);
    expect(e).toMatchObject({ codigo: 'STOCK_INSUFICIENTE', details: { productos } });
  });

  it('FR-014 OPERACION_NO_PERMITIDA conserva la regla y los productos', () => {
    const e = traducirErrorFuncion(
      raise('OPERACION_NO_PERMITIDA', {
        regla: 'PRODUCTO_NO_DISPONIBLE',
        productos: [{ productId: 'p1', nombre: null }],
      }),
    );
    expect(e).toMatchObject({
      codigo: 'OPERACION_NO_PERMITIDA',
      details: { regla: 'PRODUCTO_NO_DISPONIBLE', productos: [{ productId: 'p1', nombre: null }] },
    });
    const clave = traducirErrorFuncion(
      raise('OPERACION_NO_PERMITIDA', { regla: 'CLAVE_IDEMPOTENCIA_REUTILIZADA' }),
    );
    expect(clave?.details).toEqual({ regla: 'CLAVE_IDEMPOTENCIA_REUTILIZADA' });
  });

  it('FR-008 VALIDACION lleva los campos', () => {
    const campos = [{ campo: 'items.0.quantity', mensaje: 'x' }];
    expect(traducirErrorFuncion(raise('VALIDACION', { campos }))).toMatchObject({
      codigo: 'VALIDACION',
      details: { campos },
    });
  });

  it('FR-019 TRANSICION_INVALIDA lleva el estado actual y la acción', () => {
    expect(
      traducirErrorFuncion(
        raise('TRANSICION_INVALIDA', { estadoActual: 'ACEPTADO', accion: 'CANCELAR' }),
      ),
    ).toMatchObject({
      codigo: 'TRANSICION_INVALIDA',
      details: { estadoActual: 'ACEPTADO', accion: 'CANCELAR' },
    });
  });

  it('RB-01 NO_ENCONTRADO es siempre el mismo error, sin importar el detalle', () => {
    const a = traducirErrorFuncion(raise('NO_ENCONTRADO', {}));
    const b = traducirErrorFuncion(raise('NO_ENCONTRADO', { algo: 'otro' }));
    expect(a).toMatchObject({ codigo: 'NO_ENCONTRADO' });
    expect(a?.message).toBe(b?.message);
    expect(a?.details).toBeUndefined();
  });

  it('Principio IX ACCESO_DENEGADO usa el mensaje único de 403', () => {
    expect(traducirErrorFuncion(raise('ACCESO_DENEGADO', {}))).toMatchObject({
      codigo: 'ACCESO_DENEGADO',
    });
  });

  it('el error de postgres.js envuelto por Drizzle (cause) también se traduce', () => {
    const envuelto = {
      message: 'Failed query',
      cause: raise('STOCK_INSUFICIENTE', { productos: [] }),
    };
    expect(traducirErrorFuncion(envuelto)).toMatchObject({ codigo: 'STOCK_INSUFICIENTE' });
  });

  it('una excepción de otro origen no se traduce (el filtro global responde 500)', () => {
    expect(traducirErrorFuncion(new Error('boom'))).toBeNull();
    expect(traducirErrorFuncion(raise('STOCK_INSUFICIENTE', {}, '23505'))).toBeNull();
    expect(traducirErrorFuncion(null)).toBeNull();
  });

  it('un código desconocido o un detalle mal formado → ERROR_INTERNO sin filtrar texto de PostgreSQL', () => {
    const desconocido = traducirErrorFuncion(raise('CODIGO_RARO', { x: 1 }));
    expect(desconocido).toMatchObject({ codigo: 'ERROR_INTERNO' });
    const malformado = traducirErrorFuncion({
      code: 'P0001',
      message: 'STOCK_INSUFICIENTE',
      detail: '{no json',
    });
    expect(malformado).toMatchObject({ codigo: 'ERROR_INTERNO' });
    for (const e of [desconocido, malformado]) {
      expect(JSON.stringify(e)).not.toMatch(/CODIGO_RARO|STOCK_INSUFICIENTE|no json/);
      expect(e?.message).not.toMatch(/CODIGO_RARO/);
    }
  });
});
