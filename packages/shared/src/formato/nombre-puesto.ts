/**
 * Nombre que ve el cliente de un puesto: su nombre comercial (el de su tienda) o "Puesto <código>" si falta o es
 * igual al código (FR-013, FR-023). La comparación ignora mayúsculas y espacios extremos.
 */
export function nombrePuesto(puesto: { code: string; name?: string | null }): string {
  const nombre = (puesto.name ?? '').trim();
  if (nombre === '' || nombre.toLowerCase() === puesto.code.trim().toLowerCase()) {
    return `Puesto ${puesto.code}`;
  }
  return nombre;
}
