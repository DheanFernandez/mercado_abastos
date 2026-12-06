'use client';

import { codigoBusquedaSchema } from '@mercado/shared';
import { useState, type FormEvent } from 'react';
import { Campo } from '@/components/form/campo';
import { CabeceraPedido, ResumenSubpedido } from '@/components/pedidos/resumen-pedido';
import { Alerta, Boton, Cargando, Pantalla } from '@/components/ui/ui';
import { listarTodosLosPedidos } from '@/lib/pedidos/api';
import { usePaginado } from '@/lib/use-paginado';

/** Todos los pedidos del mercado, solo lectura (FR-022), con búsqueda por código "AYM-XXXXXX" (FR-020, spec 011). */
export default function PaginaPedidosAdmin() {
  const [texto, setTexto] = useState('');
  const [codigo, setCodigo] = useState('');
  const [errorCodigo, setErrorCodigo] = useState<string | undefined>();
  const lista = usePaginado(
    (cursor) => listarTodosLosPedidos(cursor, codigo || undefined),
    `admin-pedidos|${codigo}`,
  );

  const buscar = (e: FormEvent) => {
    e.preventDefault();
    if (texto.trim() === '') {
      setErrorCodigo(undefined);
      setCodigo('');
      return;
    }
    const valido = codigoBusquedaSchema.safeParse(texto);
    if (!valido.success) {
      setErrorCodigo(valido.error.issues[0]?.message ?? 'Código no válido.');
      return;
    }
    setErrorCodigo(undefined);
    setCodigo(valido.data);
  };

  return (
    <Pantalla
      titulo="Pedidos"
      descripcion="Solo lectura. Cada pedido muestra su código y su estado."
      ancho="max-w-3xl"
    >
      <form
        role="search"
        onSubmit={buscar}
        noValidate
        className="flex flex-col gap-2 sm:flex-row sm:items-end"
      >
        <div className="flex-1">
          <Campo
            etiqueta="Buscar por código"
            placeholder="AYM-AB12CD o los primeros caracteres"
            value={texto}
            onChange={(e) => setTexto(e.target.value)}
            error={errorCodigo}
            autoComplete="off"
          />
        </div>
        <Boton type="submit">Buscar</Boton>
      </form>
      {lista.cargando && <Cargando />}
      {lista.error && <Alerta>{lista.error}</Alerta>}
      {!lista.cargando && !lista.error && lista.items.length === 0 && (
        <Alerta tipo="info">
          {codigo ? 'No hay pedidos con ese código.' : 'Todavía no hay pedidos.'}
        </Alerta>
      )}
      {lista.items.length > 0 && (
        <ul className="flex flex-col gap-4">
          {lista.items.map((pedido) => (
            <li
              key={pedido.id}
              data-testid="pedido-admin"
              className="flex flex-col gap-3 rounded-tarjeta border border-borde bg-background p-3 shadow-sm"
            >
              <CabeceraPedido pedido={pedido} />
              {pedido.subOrders.map((sub) => (
                <ResumenSubpedido key={sub.id} subpedido={sub} />
              ))}
            </li>
          ))}
        </ul>
      )}
      {lista.hayMas && (
        <Boton
          variante="secundario"
          cargando={lista.cargandoMas}
          textoCargando="Cargando…"
          onClick={lista.cargarMas}
        >
          Cargar más
        </Boton>
      )}
    </Pantalla>
  );
}
