import { exigirPuestoActivo } from './puesto-operable.js';

describe('puesto operable (FR-010)', () => {
  it('FR-010 un puesto ACTIVO permite escribir', () => {
    expect(() => exigirPuestoActivo({ estado: 'ACTIVO' })).not.toThrow();
  });

  it.each(['INACTIVO', 'SUSPENDIDO'])(
    'FR-010 un puesto %s lanza OPERACION_NO_PERMITIDA con la regla PUESTO_NO_ACTIVO',
    (estado) => {
      expect.assertions(2);
      try {
        exigirPuestoActivo({ estado });
      } catch (error) {
        expect(error).toMatchObject({
          codigo: 'OPERACION_NO_PERMITIDA',
          details: { regla: 'PUESTO_NO_ACTIVO' },
        });
        expect((error as Error).message).toContain('no está activo');
      }
    },
  );
});
