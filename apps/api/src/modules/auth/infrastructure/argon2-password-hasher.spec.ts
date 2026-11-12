import type { AppConfig } from '../../../config/env.schema.js';
import { Argon2PasswordHasher, type MotorArgon2 } from './argon2-password-hasher.js';

const config = {
  ARGON2_MEMORY_KIB: 19456,
  ARGON2_TIME_COST: 2,
  ARGON2_PARALLELISM: 1,
} as AppConfig;

const mediana = (valores: number[]) => {
  const orden = [...valores].sort((a, b) => a - b);
  return orden[Math.floor(orden.length / 2)]!;
};

describe('Argon2PasswordHasher', () => {
  it('FR-039 genera un hash argon2id en formato PHC con los parámetros configurados', async () => {
    const hasher = new Argon2PasswordHasher(config);
    const hash = await hasher.hashear('clave segura ñ 😀');

    expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$[A-Za-z0-9+/]+\$[A-Za-z0-9+/]+$/);
    expect(hash).not.toContain('clave');

    const otro = await new Argon2PasswordHasher({ ...config, ARGON2_TIME_COST: 3 }).hashear('x');
    expect(otro).toContain('$m=19456,t=3,p=1$');
  });

  it('FR-039 verifica y rechaza contraseñas', async () => {
    const hasher = new Argon2PasswordHasher(config);
    const hash = await hasher.hashear('clave segura ñ 😀');

    await expect(hasher.verificar(hash, 'clave segura ñ 😀')).resolves.toBe(true);
    await expect(hasher.verificar(hash, 'clave segura n 😀')).resolves.toBe(false);
    await expect(hasher.verificar('no-es-un-hash', 'x')).resolves.toBe(false);
    await expect(hasher.verificarFicticio('clave segura ñ 😀')).resolves.toBe(false);
  });

  it('R4 limita a 4 cálculos simultáneos', async () => {
    let activos = 0;
    let maximo = 0;
    const lento = async () => {
      activos++;
      maximo = Math.max(maximo, activos);
      await new Promise((resolve) => setTimeout(resolve, 15));
      activos--;
    };
    const motor: MotorArgon2 = {
      hash: async () => {
        await lento();
        return '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA';
      },
      verify: async () => {
        await lento();
        return false;
      },
    };
    const hasher = new Argon2PasswordHasher(config, motor);

    await Promise.all([
      ...Array.from({ length: 6 }, () => hasher.hashear('x')),
      ...Array.from({ length: 6 }, () => hasher.verificar('$argon2id$x', 'x')),
      ...Array.from({ length: 6 }, () => hasher.verificarFicticio('x')),
    ]);

    expect(maximo).toBe(4);
    expect(activos).toBe(0);
  });

  it('FR-009 verificar contra el hash ficticio tarda lo mismo que contra uno real', async () => {
    const hasher = new Argon2PasswordHasher(config);
    await hasher.onModuleInit();
    const real = await hasher.hashear('clave-real-del-usuario');
    const medir = async (fn: () => Promise<boolean>) => {
      const inicio = performance.now();
      await fn();
      return performance.now() - inicio;
    };

    const tiemposReal: number[] = [];
    const tiemposFicticio: number[] = [];
    for (let i = 0; i < 11; i++) {
      tiemposReal.push(await medir(() => hasher.verificar(real, 'intento-incorrecto')));
      tiemposFicticio.push(await medir(() => hasher.verificarFicticio('intento-incorrecto')));
    }

    // Criterio de research R4: las medianas difieren menos del 30 %.
    const [a, b] = [mediana(tiemposReal), mediana(tiemposFicticio)];
    expect(Math.abs(a - b) / Math.max(a, b)).toBeLessThan(0.3);
  });
});
