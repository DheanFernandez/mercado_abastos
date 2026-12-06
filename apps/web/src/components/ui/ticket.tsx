import type { ReactNode } from 'react';

/** Comprobante imprimible (`data-ticket`: al imprimir solo se ve este bloque; ver globals.css). */
export function Ticket({
  titulo,
  codigo,
  pin,
  children,
}: {
  titulo: string;
  codigo?: string;
  /** PIN de entrega: solo se pasa donde el rol puede verlo. */
  pin?: string;
  children: ReactNode;
}) {
  return (
    <article
      data-ticket
      className="flex flex-col gap-3 rounded-tarjeta border border-borde bg-background p-4 shadow-sm"
    >
      <header className="flex items-baseline justify-between gap-3 border-b border-dashed border-borde pb-3">
        <h2 className="font-extrabold">{titulo}</h2>
        {codigo && <span className="font-mono text-sm font-bold tracking-wider">{codigo}</span>}
      </header>
      {children}
      {pin && (
        <p className="rounded-control bg-navy px-3 py-2 text-center text-white">
          PIN de entrega{' '}
          <span className="ml-2 font-mono text-lg font-extrabold tracking-widest">{pin}</span>
        </p>
      )}
    </article>
  );
}
