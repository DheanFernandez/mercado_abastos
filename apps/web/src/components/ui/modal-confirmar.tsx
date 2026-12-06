'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { Boton } from './ui';

/** Confirmación de acciones destructivas o irreversibles. Usa <dialog>: foco atrapado y Escape nativos. */
export function ModalConfirmar({
  abierto,
  titulo,
  children,
  textoConfirmar = 'Confirmar',
  textoCancelar = 'Cancelar',
  peligro = false,
  cargando = false,
  onConfirmar,
  onCancelar,
}: {
  abierto: boolean;
  titulo: string;
  children?: ReactNode;
  textoConfirmar?: string;
  textoCancelar?: string;
  peligro?: boolean;
  cargando?: boolean;
  onConfirmar: () => void;
  onCancelar: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialogo = ref.current;
    if (!dialogo) return;
    if (abierto && !dialogo.open) dialogo.showModal();
    if (!abierto && dialogo.open) dialogo.close();
  }, [abierto]);
  return (
    <dialog
      ref={ref}
      aria-labelledby="modal-titulo"
      onCancel={(e) => {
        e.preventDefault();
        onCancelar();
      }}
      className="m-auto w-[calc(100%-2rem)] max-w-md rounded-panel border border-borde bg-background p-5 shadow-lg backdrop:bg-navy/50"
    >
      <h2 id="modal-titulo" className="text-lg font-extrabold">
        {titulo}
      </h2>
      {children && <div className="mt-2 text-secundario">{children}</div>}
      <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Boton variante="secundario" onClick={onCancelar} disabled={cargando}>
          {textoCancelar}
        </Boton>
        <Boton
          variante={peligro ? 'peligro' : 'primario'}
          onClick={onConfirmar}
          cargando={cargando}
          textoCargando="Procesando…"
        >
          {textoConfirmar}
        </Boton>
      </div>
    </dialog>
  );
}
