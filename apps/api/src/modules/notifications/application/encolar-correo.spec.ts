import { Logger } from '@nestjs/common';
import { EncolarCorreo, TIEMPO_LIMITE_ENCOLADO_MS } from './encolar-correo.js';
import { plantillaActivacion, plantillaRecuperacion } from './plantillas/index.js';

const correo = { para: 'ana@mail.com', asunto: 'Asunto', html: '<p>x</p>', texto: 'x' };

describe('EncolarCorreo', () => {
  beforeEach(() => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('devuelve ENCOLADO cuando la cola acepta el correo', async () => {
    const cola = { agregar: vi.fn().mockResolvedValue(undefined) };

    await expect(new EncolarCorreo(cola).encolar(correo)).resolves.toBe('ENCOLADO');
    expect(cola.agregar).toHaveBeenCalledWith(correo);
  });

  it('Principio X si el encolado falla o tarda más de 2 s devuelve NO_ENCOLADO sin lanzar', async () => {
    const falla = { agregar: vi.fn().mockRejectedValue(new Error('Connection is closed.')) };
    await expect(new EncolarCorreo(falla).encolar(correo)).resolves.toBe('NO_ENCOLADO');

    vi.useFakeTimers();
    const cuelga = { agregar: vi.fn().mockReturnValue(new Promise(() => {})) };
    const resultado = new EncolarCorreo(cuelga).encolar(correo);
    await vi.advanceTimersByTimeAsync(TIEMPO_LIMITE_ENCOLADO_MS - 1);
    let terminado = false;
    void resultado.then(() => (terminado = true));
    await Promise.resolve();
    expect(terminado).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await expect(resultado).resolves.toBe('NO_ENCOLADO');
    expect(TIEMPO_LIMITE_ENCOLADO_MS).toBe(2000);
  });
});

describe('plantillas de correo', () => {
  const token = 'a'.repeat(43);

  it('R4 el enlace de activación lleva el token en el fragmento', () => {
    const correo = plantillaActivacion({
      appWebUrl: 'https://mercado.vercel.app',
      nombre: 'Ana <script>',
      token,
      horasValidez: 72,
    });

    expect(correo.texto).toContain(`https://mercado.vercel.app/activar#t=${token}`);
    expect(correo.html).toContain(`https://mercado.vercel.app/activar#t=${token}`);
    expect(correo.texto).toContain('72 horas');
    // El nombre se escapa en el HTML.
    expect(correo.html).toContain('Ana &lt;script&gt;');
    expect(correo.html).not.toContain('<script>');
  });

  it('R4 el enlace de recuperación lleva el token en el fragmento y caduca a los 30 min', () => {
    const correo = plantillaRecuperacion({
      appWebUrl: 'http://localhost:3000',
      nombre: 'Ana',
      token,
      minutosValidez: 30,
    });

    expect(correo.texto).toContain(`http://localhost:3000/restablecer#t=${token}`);
    expect(correo.texto).toContain('30 minutos');
    expect(correo.asunto).toMatch(/contraseña/i);
  });
});
