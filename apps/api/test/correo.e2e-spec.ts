import { randomUUID } from 'node:crypto';
import { EncolarCorreo } from '../src/modules/notifications/application/encolar-correo.js';
import { plantillaActivacion } from '../src/modules/notifications/application/plantillas/index.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

const token = 'b'.repeat(43);

function correoPara(para: string) {
  return {
    para,
    ...plantillaActivacion({
      appWebUrl: 'http://localhost:3000',
      nombre: 'Ana',
      token,
      horasValidez: 72,
    }),
  };
}

describe('correo (integración)', () => {
  it('R7 un correo encolado llega al adaptador de consola', async () => {
    const t: AppPrueba = await crearAppPrueba();
    try {
      await t.limpiar();
      const para = `correo-${randomUUID()}@mail.com`;

      await expect(t.app.get(EncolarCorreo).encolar(correoPara(para))).resolves.toBe('ENCOLADO');

      const recibido = await t.esperarCorreo(para);
      expect(recibido.texto).toContain(`http://localhost:3000/activar#t=${token}`);
    } finally {
      await t.cerrar();
    }
  });

  it('Principio X sin Redis el encolado devuelve NO_ENCOLADO en menos de 3 s', async () => {
    const t = await crearAppPrueba({ redisCaido: true });
    try {
      const inicio = performance.now();
      const resultado = await t.app
        .get(EncolarCorreo)
        .encolar(correoPara(`sin-redis-${randomUUID()}@mail.com`));

      expect(resultado).toBe('NO_ENCOLADO');
      expect(performance.now() - inicio).toBeLessThan(3000);
    } finally {
      await t.cerrar();
    }
  });
});
