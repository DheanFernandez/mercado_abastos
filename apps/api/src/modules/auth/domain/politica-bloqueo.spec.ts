import {
  bloqueadoPorRecuento,
  consultarBloqueo,
  registrarFallo,
  SIN_FALLOS,
  type EstadoFallos,
  type PoliticaBloqueo,
} from './politica-bloqueo.js';

const politica: PoliticaBloqueo = { maxFallos: 5, ventanaSegundos: 900, bloqueoSegundos: 900 };
const MIN = 60_000;
const inicio = new Date('2026-10-11T12:00:00Z');
const en = (ms: number) => new Date(inicio.getTime() + ms);

function fallar(veces: number, estado: EstadoFallos = SIN_FALLOS, desde = 0, p = politica) {
  let actual = estado;
  for (let i = 0; i < veces; i++) actual = registrarFallo(actual, en(desde + i * 1000), p);
  return actual;
}

describe('política de bloqueo por email', () => {
  it('FR-010 bloquea el email tras 5 fallos seguidos durante 15 min', () => {
    const cuatro = fallar(4);
    expect(consultarBloqueo(cuatro, en(5000)).bloqueado).toBe(false);

    const cinco = fallar(1, cuatro, 4000);
    expect(consultarBloqueo(cinco, en(5000))).toEqual({
      bloqueado: true,
      reintentarEnSegundos: 899,
    });
    expect(consultarBloqueo(cinco, en(4000 + 15 * MIN - 1)).bloqueado).toBe(true);
    expect(consultarBloqueo(cinco, en(4000 + 15 * MIN)).bloqueado).toBe(false);
  });

  it('FR-010 los fallos fuera de la ventana de 15 min no se acumulan', () => {
    const viejos = fallar(4);
    const despues = registrarFallo(viejos, en(16 * MIN), politica);

    expect(despues.fallos).toBe(1);
    expect(consultarBloqueo(despues, en(16 * MIN)).bloqueado).toBe(false);
  });

  it('FR-010 un login correcto reinicia el contador', () => {
    // El reinicio deja el estado vacío: tras 4 fallos y un acierto, hacen falta 5 fallos más.
    const reiniciado = SIN_FALLOS;
    const cuatroMas = fallar(4, reiniciado, 10_000);
    expect(consultarBloqueo(cuatroMas, en(20_000)).bloqueado).toBe(false);
    expect(consultarBloqueo(fallar(1, cuatroMas, 15_000), en(20_000)).bloqueado).toBe(true);
  });

  it('FR-010 los valores salen de la configuración', () => {
    const estricta: PoliticaBloqueo = { maxFallos: 3, ventanaSegundos: 60, bloqueoSegundos: 120 };
    const tres = fallar(3, SIN_FALLOS, 0, estricta);

    expect(consultarBloqueo(tres, en(3000))).toEqual({
      bloqueado: true,
      reintentarEnSegundos: 119,
    });
    expect(consultarBloqueo(tres, en(2000 + 120_000)).bloqueado).toBe(false);

    expect(bloqueadoPorRecuento(4, politica)).toBe(false);
    expect(bloqueadoPorRecuento(5, politica)).toBe(true);
    expect(bloqueadoPorRecuento(3, estricta)).toBe(true);
  });
});
