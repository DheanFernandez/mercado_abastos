import { traducirErrorPago } from './errores-funciones.js';

const pg = (message: string, detail = '{}') => ({ code: 'P0001', message, detail });

describe('traducirErrorPago', () => {
  it('RB-01 NO_ENCONTRADO usa el mensaje único de pedido no encontrado', () => {
    const e = traducirErrorPago(pg('NO_ENCONTRADO'));
    expect(e?.codigo).toBe('NO_ENCONTRADO');
    expect(e?.message).toBe('El pedido no existe o no está disponible.');
  });

  it('traduce el error aunque Drizzle lo envuelva en cause', () => {
    expect(
      traducirErrorPago({ message: 'Failed query', cause: pg('TRANSICION_INVALIDA') })?.codigo,
    ).toBe('TRANSICION_INVALIDA');
  });

  it('REEMBOLSO_EXCEDE_PAGO conserva su regla en details', () => {
    const e = traducirErrorPago(pg('OPERACION_NO_PERMITIDA', '{"regla":"REEMBOLSO_EXCEDE_PAGO"}'));
    expect(e?.codigo).toBe('OPERACION_NO_PERMITIDA');
    expect(e?.details).toEqual({ regla: 'REEMBOLSO_EXCEDE_PAGO' });
  });

  it('un código desconocido o un detail ilegible es ERROR_INTERNO sin filtrar el texto de PostgreSQL', () => {
    expect(traducirErrorPago(pg('LO_QUE_SEA'))?.codigo).toBe('ERROR_INTERNO');
    const roto = traducirErrorPago(pg('NO_ENCONTRADO', 'no es json'));
    expect(roto?.codigo).toBe('ERROR_INTERNO');
    expect(roto?.message).not.toContain('json');
  });

  it('un error que no es de las funciones (otro SQLSTATE) devuelve null', () => {
    expect(traducirErrorPago({ code: '23505', message: 'duplicate key' })).toBeNull();
    expect(traducirErrorPago(new Error('x'))).toBeNull();
  });
});
