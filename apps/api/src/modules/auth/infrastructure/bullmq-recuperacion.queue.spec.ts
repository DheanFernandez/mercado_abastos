import {
  BullmqColaRecuperacion,
  NOMBRE_COLA_RECUPERACION,
  OPCIONES_TRABAJO_RECUPERACION,
} from './bullmq-recuperacion.queue.js';

describe('cola de recuperación (BullMQ)', () => {
  it('R4 reintenta 5 veces con espera exponencial desde 30 s', () => {
    expect(OPCIONES_TRABAJO_RECUPERACION.attempts).toBe(5);
    expect(OPCIONES_TRABAJO_RECUPERACION.backoff).toEqual({ type: 'exponential', delay: 30_000 });
  });

  it('R4 los trabajos (que llevan un email) se descartan pronto: completados a la hora, fallidos a las 24 h', () => {
    expect(OPCIONES_TRABAJO_RECUPERACION.removeOnComplete).toEqual({ age: 3_600 });
    expect(OPCIONES_TRABAJO_RECUPERACION.removeOnFail).toEqual({ age: 86_400 });
  });

  it('R4 la cola propia no se mezcla con la de correo', () => {
    expect(NOMBRE_COLA_RECUPERACION).toBe('recuperacion');
  });

  it('Principio X antes de iniciarse, agregar falla en vez de perder la solicitud', async () => {
    const cola = new BullmqColaRecuperacion('redis://127.0.0.1:1', {} as never);

    await expect(
      cola.agregar({ email: 'rosa@mail.com', ip: null, requestId: null }),
    ).rejects.toThrow(/no está iniciada/);
  });
});
