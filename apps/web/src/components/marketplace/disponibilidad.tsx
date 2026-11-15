const BASE = 'inline-flex items-center rounded-full border px-2 py-0.5 text-xs font-medium';

/** "Disponible" o "Agotado": nunca el stock exacto (FR-002). */
export function Disponibilidad({ disponible }: { disponible: boolean }) {
  return disponible ? (
    <span
      className={`${BASE} border-green-600/40 bg-green-50 text-green-800 dark:bg-green-950/40 dark:text-green-300`}
    >
      Disponible
    </span>
  ) : (
    <span
      className={`${BASE} border-black/15 bg-zinc-50 text-zinc-700 dark:border-white/15 dark:bg-zinc-900 dark:text-zinc-300`}
    >
      Agotado
    </span>
  );
}
