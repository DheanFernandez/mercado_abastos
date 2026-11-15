import {
  debeRegistrarActividad,
  esSesionValida,
  inactividadParaRol,
  nuevaSesion,
  type PoliticaSesion,
} from './sesion.js';

const politica: PoliticaSesion = {
  inactividadAdminSegundos: 1800,
  inactividadRestoSegundos: 604800,
  duracionMaximaSegundos: 2592000,
};
const MIN = 60_000;
const DIA = 24 * 60 * MIN;
const inicio = new Date('2026-10-11T12:00:00Z');
const despues = (ms: number) => new Date(inicio.getTime() + ms);

const sesionDe = (rol: Parameters<typeof inactividadParaRol>[0]) =>
  nuevaSesion({ id: 's1', usuarioId: 'u1', rol, ahora: inicio, politica });

describe('sesión', () => {
  it('FR-015 la inactividad depende del rol (admin 30 min, resto 7 días)', () => {
    expect(inactividadParaRol('ADMIN', politica)).toBe(1800);
    for (const rol of ['CLIENTE', 'COMERCIANTE', 'REPARTIDOR'] as const) {
      expect(inactividadParaRol(rol, politica)).toBe(604800);
    }

    const admin = sesionDe('ADMIN');
    expect(esSesionValida(admin, 'ACTIVA', despues(29 * MIN))).toBe(true);
    expect(esSesionValida(admin, 'ACTIVA', despues(31 * MIN))).toBe(false);

    const cliente = sesionDe('CLIENTE');
    expect(esSesionValida(cliente, 'ACTIVA', despues(7 * DIA - MIN))).toBe(true);
    expect(esSesionValida(cliente, 'ACTIVA', despues(7 * DIA + MIN))).toBe(false);
  });

  it('FR-015 la sesión vence a los 30 días aunque haya actividad', () => {
    const sesion = sesionDe('CLIENTE');
    expect(sesion.venceEn).toEqual(despues(30 * DIA));

    const activa = { ...sesion, ultimaActividadEn: despues(30 * DIA - MIN) };
    expect(esSesionValida(activa, 'ACTIVA', despues(30 * DIA - 1000))).toBe(true);
    expect(esSesionValida(activa, 'ACTIVA', despues(30 * DIA))).toBe(false);
  });

  it('FR-016 una sesión revocada no es válida', () => {
    const revocada = {
      ...sesionDe('CLIENTE'),
      revocadaEn: despues(MIN),
      motivoRevocacion: 'LOGOUT' as const,
    };
    expect(esSesionValida(revocada, 'ACTIVA', despues(2 * MIN))).toBe(false);
  });

  it('FR-012 la sesión de una cuenta no ACTIVA no es válida', () => {
    const sesion = sesionDe('REPARTIDOR');
    expect(esSesionValida(sesion, 'SUSPENDIDA', despues(MIN))).toBe(false);
    expect(esSesionValida(sesion, 'PENDIENTE_ACTIVACION', despues(MIN))).toBe(false);
    expect(esSesionValida(sesion, 'ACTIVA', despues(MIN))).toBe(true);
  });

  it('R2 la actividad se registra como mucho una vez por minuto', () => {
    const sesion = sesionDe('CLIENTE');
    expect(debeRegistrarActividad(sesion, despues(59_000))).toBe(false);
    expect(debeRegistrarActividad(sesion, despues(MIN))).toBe(true);
  });
});
