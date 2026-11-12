import { DIAS_SEMANA, type Horario } from '@mercado/shared';
import { mismoHorario, validarHorario } from './horario.js';

const cerrado = (): Horario => DIAS_SEMANA.map((day) => ({ day, closed: true as const }));

function conDia(indice: number, opensAt: string, closesAt: string): Horario {
  const horario = cerrado();
  horario[indice] = { day: DIAS_SEMANA[indice]!, closed: false, opensAt, closesAt };
  return horario;
}

describe('horario de atención (FR-020, research R9)', () => {
  it('FR-020 un horario de 7 días en orden con apertura antes del cierre es válido', () => {
    expect(() => validarHorario(conDia(0, '06:00', '14:00'))).not.toThrow();
    expect(() => validarHorario(cerrado())).not.toThrow();
  });

  it('FR-020 un tramo invertido o vacío se rechaza con VALIDACION en hours.N, nombrando el día', () => {
    for (const [abre, cierra] of [
      ['14:00', '06:00'],
      ['08:00', '08:00'],
    ]) {
      try {
        validarHorario(conDia(4, abre!, cierra!));
        throw new Error('no lanzó');
      } catch (e) {
        expect(e).toMatchObject({
          codigo: 'VALIDACION',
          details: { campos: [{ campo: 'hours.4', mensaje: expect.stringContaining('viernes') }] },
        });
      }
    }
  });

  it('FR-020 un horario con días de menos o desordenado se rechaza', () => {
    expect(() => validarHorario(cerrado().slice(1))).toThrow();
    const desordenado = cerrado();
    [desordenado[0], desordenado[1]] = [desordenado[1]!, desordenado[0]!];
    expect(() => validarHorario(desordenado)).toThrow();
  });

  it('FR-029 mismoHorario compara día a día (para auditar solo cambios reales)', () => {
    expect(mismoHorario(cerrado(), cerrado())).toBe(true);
    expect(mismoHorario(cerrado(), conDia(0, '06:00', '14:00'))).toBe(false);
    expect(mismoHorario(conDia(0, '06:00', '14:00'), conDia(0, '06:00', '14:30'))).toBe(false);
  });
});
