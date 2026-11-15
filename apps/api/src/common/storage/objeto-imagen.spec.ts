import { objetoValido } from './objeto-imagen.js';

describe('objeto de imagen subido (FR-016)', () => {
  it.each([
    ['image/webp', 24, 'webp', true],
    ['image/jpeg', 2_097_152, 'jpg', true],
    ['image/png', 1, 'png', true],
    ['image/gif', 24, 'webp', false],
    ['text/html', 24, 'webp', false],
    ['image/webp', 24, 'png', false],
    ['image/png', 24, 'jpg', false],
    ['image/webp', 0, 'webp', false],
    ['image/webp', 2_097_153, 'webp', false],
    ['image/webp', 1.5, 'webp', false],
    ['image/webp', Number.NaN, 'webp', false],
  ])('FR-016 objeto %s de %s bytes con extensión %s → %s', (tipo, tamanoBytes, extension, ok) => {
    expect(objetoValido({ tipo, tamanoBytes }, extension)).toBe(ok);
  });
});
