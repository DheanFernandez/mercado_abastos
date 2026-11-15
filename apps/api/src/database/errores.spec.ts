import { esViolacionUnica, traducirViolacionUnica } from './errores.js';

function violacion(restriccion: string): Error {
  // Drizzle envuelve el error de postgres.js en `cause`.
  return new Error('Failed query', {
    cause: Object.assign(new Error('duplicate key'), {
      code: '23505',
      constraint_name: restriccion,
    }),
  });
}

describe('errores de la BD', () => {
  it('detecta una violación única por nombre de restricción, también envuelta', () => {
    expect(esViolacionUnica(violacion('stalls_code_uidx'), 'stalls_code_uidx')).toBe(true);
    expect(esViolacionUnica(violacion('stalls_code_uidx'), 'sectors_name_uidx')).toBe(false);
    expect(esViolacionUnica(new Error('otro'), 'stalls_code_uidx')).toBe(false);
  });

  it('R7 traduce cada restricción de su mapa y deja pasar los demás errores', () => {
    const mapa = {
      stalls_code_uidx: () => new Error('CODIGO_EN_USO'),
      stalls_sector_number_uidx: () => new Error('NUMERO_EN_USO'),
    };
    expect((traducirViolacionUnica(violacion('stalls_code_uidx'), mapa) as Error).message).toBe(
      'CODIGO_EN_USO',
    );
    expect(
      (traducirViolacionUnica(violacion('stalls_sector_number_uidx'), mapa) as Error).message,
    ).toBe('NUMERO_EN_USO');
    const otro = violacion('users_email_unique');
    expect(traducirViolacionUnica(otro, mapa)).toBe(otro);
  });
});
