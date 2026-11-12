import { RevocarSesiones } from './revocar-sesiones.service.js';

const AHORA = new Date('2026-10-11T12:00:00Z');
const TX = { soy: 'la transacción' } as never;

function preparar() {
  const sesiones = {
    crear: vi.fn(),
    buscarConUsuario: vi.fn(),
    tocarActividad: vi.fn(),
    revocar: vi.fn().mockResolvedValue(true),
    revocarTodas: vi.fn().mockResolvedValue(['s1', 's2']),
    buscarPorRefresh: vi.fn(),
    rotarRefresh: vi.fn(),
    registrarActividad: vi.fn(),
  };
  const cache = { marcar: vi.fn(), consultar: vi.fn(), borrar: vi.fn().mockResolvedValue(true) };
  const servicio = new RevocarSesiones(sesiones, cache, { ahora: () => AHORA });
  return { servicio, sesiones, cache };
}

describe('RevocarSesiones', () => {
  it('FR-016 revocar todas las sesiones borra sus marcas sess:{sid} y registra el motivo', async () => {
    const { servicio, sesiones, cache } = preparar();

    const revocadas = await servicio.revocarTodas('u1', 'SUSPENSION', TX);
    expect(sesiones.revocarTodas).toHaveBeenCalledWith('u1', 'SUSPENSION', AHORA, TX);
    expect(revocadas).toEqual(['s1', 's2']);
    // Las marcas se borran después del commit, no dentro de la transacción.
    expect(cache.borrar).not.toHaveBeenCalled();

    await servicio.limpiarMarcas(revocadas);
    expect(cache.borrar).toHaveBeenCalledWith(['s1', 's2']);
  });

  it('FR-013 revocar una sesión devuelve su id solo si estaba abierta', async () => {
    const { servicio, sesiones } = preparar();

    expect(await servicio.revocarUna('s1', 'LOGOUT', TX)).toEqual(['s1']);
    expect(sesiones.revocar).toHaveBeenCalledWith('s1', 'LOGOUT', AHORA, TX);

    sesiones.revocar.mockResolvedValueOnce(false);
    expect(await servicio.revocarUna('s1', 'LOGOUT', TX)).toEqual([]);
  });

  it('Principio V si Redis no borra las marcas no lanza (caducan solas en 60 s)', async () => {
    const { servicio, cache } = preparar();
    cache.borrar.mockResolvedValueOnce(false);

    await expect(servicio.limpiarMarcas(['s1'])).resolves.toBeUndefined();
    await expect(servicio.limpiarMarcas([])).resolves.toBeUndefined();
  });
});
