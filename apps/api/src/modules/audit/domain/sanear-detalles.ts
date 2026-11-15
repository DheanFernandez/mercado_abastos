// FR-037: `details` nunca guarda contraseñas, tokens, cookies ni cabeceras Authorization.
// Se comparan las claves sin mayúsculas, guiones ni guiones bajos, en cualquier nivel.

const FRAGMENTOS_SECRETOS = [
  'password',
  'contrasena',
  'token',
  'cookie',
  'authorization',
  'secret',
];

export function esClaveSecreta(clave: string): boolean {
  const normalizada = clave.toLowerCase().replace(/[-_\s]/g, '');
  return FRAGMENTOS_SECRETOS.some((fragmento) => normalizada.includes(fragmento));
}

function sanear(valor: unknown): unknown {
  if (Array.isArray(valor)) return valor.map(sanear);
  if (valor !== null && typeof valor === 'object' && !(valor instanceof Date)) {
    return Object.fromEntries(
      Object.entries(valor)
        .filter(([clave]) => !esClaveSecreta(clave))
        .map(([clave, interno]) => [clave, sanear(interno)]),
    );
  }
  return valor;
}

/** Copia de `detalles` sin ninguna clave que pueda contener un secreto. */
export function sanearDetalles(detalles: Record<string, unknown>): Record<string, unknown> {
  return sanear(detalles) as Record<string, unknown>;
}
