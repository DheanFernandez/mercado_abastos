/**
 * `true` si el error (o su causa: Drizzle envuelve el error de postgres.js) es una violación de la
 * restricción única `restriccion` (SQLSTATE 23505).
 */
export function esViolacionUnica(error: unknown, restriccion: string): boolean {
  for (let actual = error; actual instanceof Error; actual = actual.cause) {
    const { code, constraint_name } = actual as { code?: unknown; constraint_name?: unknown };
    if (code === '23505' && constraint_name === restriccion) return true;
  }
  return false;
}

/**
 * Traduce una violación de cualquiera de las restricciones únicas de `mapa` al error que devuelve su
 * fábrica (p. ej. `stalls_code_uidx` → `CODIGO_EN_USO`, research R7 de la 002). Si el error no es una de
 * esas violaciones, lo devuelve tal cual para que se propague.
 */
export function traducirViolacionUnica(
  error: unknown,
  mapa: Readonly<Record<string, () => Error>>,
): unknown {
  for (const [restriccion, fabrica] of Object.entries(mapa)) {
    if (esViolacionUnica(error, restriccion)) return fabrica();
  }
  return error;
}
