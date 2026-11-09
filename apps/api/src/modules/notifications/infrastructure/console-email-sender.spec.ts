import { Logger } from '@nestjs/common';
import { ConsoleEmailSender } from './console-email-sender.js';

describe('ConsoleEmailSender', () => {
  it('R7 en pruebas guarda el correo en memoria para leer el enlace', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const sender = new ConsoleEmailSender();
    const correo = {
      para: 'ana@mail.com',
      asunto: 'Activa tu cuenta',
      html: '<a href="http://localhost:3000/activar#t=abc">Activar</a>',
      texto: 'http://localhost:3000/activar#t=abc',
    };

    await sender.enviar(correo);

    expect(sender.enviados).toEqual([correo]);
    expect(sender.ultimoPara('ana@mail.com')).toEqual(correo);
    expect(sender.ultimoPara('otro@mail.com')).toBeUndefined();
  });

  it('FR-042 entrega cada correo completo al buzón local', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const buzon = { guardar: vi.fn().mockResolvedValue(undefined) };
    const sender = new ConsoleEmailSender(buzon as never);
    const correo = { para: 'ana@mail.com', asunto: 'x', tipo: 'activacion', html: 'h', texto: 't' };

    await sender.enviar(correo);

    expect(buzon.guardar).toHaveBeenCalledWith(correo);
  });

  it('conserva como mucho los últimos 100 correos', async () => {
    vi.spyOn(Logger.prototype, 'log').mockImplementation(() => {});
    const sender = new ConsoleEmailSender();
    for (let i = 0; i < 105; i++) {
      await sender.enviar({ para: `u${i}@mail.com`, asunto: 'x', html: 'x', texto: 'x' });
    }

    expect(sender.enviados).toHaveLength(100);
    expect(sender.enviados[0]?.para).toBe('u5@mail.com');
  });
});
