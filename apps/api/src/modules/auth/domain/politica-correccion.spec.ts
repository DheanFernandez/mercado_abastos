import type { EstadoCuenta } from '@mercado/shared';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { calcularCorreccion } from './politica-correccion.js';

const actual = (estado: EstadoCuenta) => ({
  nombre: 'Rosa Quispe',
  telefono: '987654321',
  email: 'rosa@mail.com',
  estado,
});

describe('política de corrección de datos', () => {
  it('FR-025a el email solo se corrige en PENDIENTE_ACTIVACION; nombre y teléfono en cualquier estado', () => {
    expect(calcularCorreccion(actual('PENDIENTE_ACTIVACION'), { email: 'rosa2@mail.com' })).toEqual(
      {
        cambios: { email: { antes: 'rosa@mail.com', despues: 'rosa2@mail.com' } },
        cambiaEmail: true,
      },
    );

    for (const estado of ['ACTIVA', 'SUSPENDIDA'] as const) {
      let error: unknown;
      try {
        calcularCorreccion(actual(estado), { name: 'Rosa Q.', email: 'rosa2@mail.com' });
      } catch (e) {
        error = e;
      }
      expect(error, estado).toBeInstanceOf(ErrorDominio);
      expect((error as ErrorDominio).codigo).toBe('EMAIL_NO_EDITABLE');
    }

    for (const estado of ['PENDIENTE_ACTIVACION', 'ACTIVA', 'SUSPENDIDA'] as const) {
      expect(
        calcularCorreccion(actual(estado), { name: 'Rosa Q.', phone: '912345678' }),
        estado,
      ).toEqual({
        cambios: {
          name: { antes: 'Rosa Quispe', despues: 'Rosa Q.' },
          phone: { antes: '987654321', despues: '912345678' },
        },
        cambiaEmail: false,
      });
    }
  });

  it('FR-025a un valor igual al actual no cuenta como cambio (tampoco el email de una cuenta activa)', () => {
    expect(
      calcularCorreccion(actual('ACTIVA'), {
        name: 'Rosa Quispe',
        email: 'rosa@mail.com',
        phone: '911111111',
      }),
    ).toEqual({
      cambios: { phone: { antes: '987654321', despues: '911111111' } },
      cambiaEmail: false,
    });
    expect(calcularCorreccion(actual('ACTIVA'), { name: 'Rosa Quispe' })).toEqual({
      cambios: {},
      cambiaEmail: false,
    });
  });
});
