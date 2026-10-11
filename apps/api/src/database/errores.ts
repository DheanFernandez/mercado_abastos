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
