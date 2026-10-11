import type { EstadoCuenta } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { estadoInicial, transicionar, type EventoCuenta } from './estado-cuenta.js';

const ESTADOS: EstadoCuenta[] = ['PENDIENTE_ACTIVACION', 'ACTIVA', 'SUSPENDIDA'];
const EVENTOS: EventoCuenta[] = ['ACTIVAR', 'SUSPENDER', 'REACTIVAR'];

describe('máquina de estados de la cuenta', () => {
  it('FR-002 VIII transiciones permitidas: alta→PENDIENTE, activar→ACTIVA, suspender desde PENDIENTE o ACTIVA, reactivar→ACTIVA con contraseña o →PENDIENTE sin ella', () => {
    expect(estadoInicial('ALTA')).toBe('PENDIENTE_ACTIVACION');
    expect(estadoInicial('REGISTRO')).toBe('ACTIVA');
    expect(estadoInicial('SEMILLA')).toBe('ACTIVA');

    expect(transicionar('PENDIENTE_ACTIVACION', 'ACTIVAR', { tieneContrasena: false })).toBe(
      'ACTIVA',
    );
    expect(transicionar('PENDIENTE_ACTIVACION', 'SUSPENDER', { tieneContrasena: false })).toBe(
      'SUSPENDIDA',
    );
    expect(transicionar('ACTIVA', 'SUSPENDER', { tieneContrasena: true })).toBe('SUSPENDIDA');
    expect(transicionar('SUSPENDIDA', 'REACTIVAR', { tieneContrasena: true })).toBe('ACTIVA');
    expect(transicionar('SUSPENDIDA', 'REACTIVAR', { tieneContrasena: false })).toBe(
      'PENDIENTE_ACTIVACION',
    );
  });

  it('VIII cualquier otra transición lanza TRANSICION_INVALIDA', () => {
    const permitidas = new Set([
      'PENDIENTE_ACTIVACION:ACTIVAR',
      'PENDIENTE_ACTIVACION:SUSPENDER',
      'ACTIVA:SUSPENDER',
      'SUSPENDIDA:REACTIVAR',
    ]);
    let rechazadas = 0;
    for (const estado of ESTADOS) {
      for (const evento of EVENTOS) {
        if (permitidas.has(`${estado}:${evento}`)) continue;
        for (const tieneContrasena of [true, false]) {
          const error = (() => {
            try {
              transicionar(estado, evento, { tieneContrasena });
            } catch (e) {
              return e;
            }
          })();
          expect(error, `${estado} + ${evento}`).toBeInstanceOf(ErrorDominio);
          expect((error as ErrorDominio).codigo).toBe('TRANSICION_INVALIDA');
          rechazadas++;
        }
      }
    }
    // 9 combinaciones menos las 4 permitidas, con y sin contraseña.
    expect(rechazadas).toBe(10);
  });
});
