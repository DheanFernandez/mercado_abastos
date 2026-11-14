import { MAX_ID_PEDIDO, MAX_RUTA_AUDITADA, textoAuditable } from './texto-auditado.js';

describe('textoAuditable (spec 002, aclaración FR-026)', () => {
  it('FR-026 deja igual un texto corto y sin caracteres de control', () => {
    expect(textoAuditable('/api/v1/me/stalls/abc', MAX_RUTA_AUDITADA)).toBe(
      '/api/v1/me/stalls/abc',
    );
  });

  it('FR-026 recorta al máximo indicado', () => {
    expect(textoAuditable('x'.repeat(5000), MAX_ID_PEDIDO)).toBe('x'.repeat(MAX_ID_PEDIDO));
    expect(textoAuditable('y'.repeat(5000), MAX_RUTA_AUDITADA)).toHaveLength(MAX_RUTA_AUDITADA);
  });

  it('FR-026 cambia \\u0000 y los demás caracteres de control por "?"', () => {
    expect(textoAuditable('a\u0000b\nc\u007f', 10)).toBe('a?b?c?');
  });

  it('FR-026 recorta por puntos de código: nunca deja medio emoji', () => {
    // Cada emoji ocupa dos unidades UTF-16: un recorte por unidades dejaría un sustituto suelto.
    expect(textoAuditable('😀'.repeat(100), 3)).toBe('😀😀😀');
  });
});
