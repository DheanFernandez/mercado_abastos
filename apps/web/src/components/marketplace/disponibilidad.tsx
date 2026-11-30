const BASE = 'inline-flex items-center rounded-control border px-2 py-0.5 text-xs font-semibold';

/** "Disponible" o "Agotado": nunca el stock exacto (FR-002). */
export function Disponibilidad({ disponible }: { disponible: boolean }) {
  return disponible ? (
    <span className={`${BASE} border-exito-borde bg-exito-fondo text-exito`}>Disponible</span>
  ) : (
    <span className={`${BASE} border-borde bg-superficie text-secundario`}>Agotado</span>
  );
}
