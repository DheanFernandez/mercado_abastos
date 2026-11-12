import { Logger } from '@nestjs/common';
import { TIEMPO_LIMITE_ENCOLADO_MS } from '../../notifications/application/encolar-correo.js';
import { SolicitarRecuperacionUseCase } from './solicitar-recuperacion.use-case.js';

const EMAIL = 'rosa@mail.com';
const ctx = { ip: '181.65.10.20', requestId: 'req-1', userAgent: 'Firefox' };

describe('SolicitarRecuperacionUseCase', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('FR-017 solicitar encola siempre un trabajo con email, ip y requestId, exista o no la cuenta', async () => {
    const cola = { agregar: vi.fn().mockResolvedValue(undefined) };
    const casoDeUso = new SolicitarRecuperacionUseCase(cola);

    // El caso de uso no conoce a los usuarios: para cualquier email hace exactamente lo mismo.
    for (const email of [EMAIL, 'nadie@mail.com']) {
      await expect(casoDeUso.solicitar(email, ctx)).resolves.toBeUndefined();
    }

    expect(cola.agregar.mock.calls).toEqual([
      [{ email: EMAIL, ip: '181.65.10.20', requestId: 'req-1' }],
      [{ email: 'nadie@mail.com', ip: '181.65.10.20', requestId: 'req-1' }],
    ]);
  });

  it('Principio VI la solicitud no deja trabajo en el proceso', async () => {
    let terminar!: () => void;
    const cola = { agregar: vi.fn().mockReturnValue(new Promise<void>((r) => (terminar = r))) };
    const casoDeUso = new SolicitarRecuperacionUseCase(cola);

    let resuelta = false;
    const solicitud = casoDeUso.solicitar(EMAIL, ctx).then(() => (resuelta = true));
    await Promise.resolve();
    expect(resuelta).toBe(false);
    terminar();
    await solicitud;

    // Sin `Promise` pendientes ni métodos para esperarlas: no hay estado fuera de la petición.
    expect(Object.keys(casoDeUso).sort()).toEqual(['cola', 'logger']);
    expect('esperarPendientes' in casoDeUso).toBe(false);
    expect('beforeApplicationShutdown' in casoDeUso).toBe(false);
  });

  it('FR-017 si el encolado falla responde SERVICIO_NO_DISPONIBLE sin el email en el log', async () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const cola = { agregar: vi.fn().mockRejectedValue(new Error('Connection is closed.')) };
    const casoDeUso = new SolicitarRecuperacionUseCase(cola);

    const rechazos = await Promise.all(
      [EMAIL, 'nadie@mail.com'].map((email) =>
        casoDeUso.solicitar(email, ctx).catch((e: unknown) => e),
      ),
    );

    // El mismo error para cualquier email: no revela si la cuenta existe.
    expect(rechazos[0]).toMatchObject({ codigo: 'SERVICIO_NO_DISPONIBLE' });
    expect(rechazos[1]).toMatchObject({ codigo: 'SERVICIO_NO_DISPONIBLE' });
    expect((rechazos[0] as Error).message).toBe((rechazos[1] as Error).message);
    expect(error).toHaveBeenCalledTimes(2);
    expect(JSON.stringify(error.mock.calls)).not.toContain('mail.com');
    expect(JSON.stringify(rechazos.map((r) => (r as Error).message))).not.toContain('mail.com');
  });

  it('FR-017 si el encolado tarda más de 2 s responde SERVICIO_NO_DISPONIBLE', async () => {
    vi.useFakeTimers();
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => {});
    const cola = { agregar: vi.fn().mockReturnValue(new Promise(() => {})) };
    const resultado = new SolicitarRecuperacionUseCase(cola)
      .solicitar(EMAIL, ctx)
      .catch((e: unknown) => e);

    await vi.advanceTimersByTimeAsync(TIEMPO_LIMITE_ENCOLADO_MS);

    await expect(resultado).resolves.toMatchObject({ codigo: 'SERVICIO_NO_DISPONIBLE' });
  });
});
