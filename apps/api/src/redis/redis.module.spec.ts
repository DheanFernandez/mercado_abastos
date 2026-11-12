import { createServer, type Server } from 'node:net';
import { Logger } from '@nestjs/common';
import { crearClienteAceleracion, OPCIONES_ACELERACION } from './redis.module.js';

async function medir(promesa: Promise<unknown>): Promise<{ ms: number; error: unknown }> {
  const inicio = performance.now();
  const error = await promesa.then(
    () => undefined,
    (e: unknown) => e,
  );
  return { ms: performance.now() - inicio, error };
}

describe('cliente Redis de aceleración', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  it('se configura sin cola offline, con un reintento y commandTimeout de 500 ms (research R5)', () => {
    expect(OPCIONES_ACELERACION).toMatchObject({
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      commandTimeout: 500,
    });
  });

  it('Principio V con Redis inaccesible un comando falla en menos de 1 s', async () => {
    const cliente = crearClienteAceleracion('redis://127.0.0.1:1');
    try {
      for (let intento = 0; intento < 3; intento++) {
        const { ms, error } = await medir(cliente.get('sess:x'));
        expect(error).toBeInstanceOf(Error);
        expect(ms).toBeLessThan(1000);
      }
    } finally {
      cliente.disconnect();
    }
  });

  it('Principio V con un Redis que acepta la conexión pero no responde, un comando falla en menos de 1 s', async () => {
    // Servidor TCP que nunca contesta: simula un Redis colgado o una red que pierde paquetes.
    const sockets: { destroy(): void }[] = [];
    const servidor: Server = createServer((socket) => sockets.push(socket));
    await new Promise<void>((resolve) => servidor.listen(0, '127.0.0.1', resolve));
    const { port } = servidor.address() as { port: number };
    const cliente = crearClienteAceleracion(`redis://127.0.0.1:${port}`);
    try {
      const { ms, error } = await medir(cliente.set('sess:x', '1', 'EX', 60));
      expect(error).toBeInstanceOf(Error);
      expect(ms).toBeLessThan(1000);
    } finally {
      cliente.disconnect();
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => servidor.close(resolve));
    }
  });
});
