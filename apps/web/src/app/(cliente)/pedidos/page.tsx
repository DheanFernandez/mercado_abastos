'use client';

import { useMemo, useState } from 'react';
import { Campo } from '@/components/form/campo';
import { ListaPedidos } from '@/components/pedidos/lista-pedidos';
import { Alerta, Boton, Cargando, EnlaceBoton, EstadoVacio, Pantalla } from '@/components/ui/ui';
import { useAutoVerificarPago } from '@/lib/pagos/use-auto-verificar-pago';
import { listarMisPedidos } from '@/lib/pedidos/api';
import { usePaginado } from '@/lib/use-paginado';

/** Texto de búsqueda → solo letras y números en mayúscula, sin el prefijo "AYM-" ("aym-ab12" y "ab12" coinciden). */
const normalizarCodigo = (texto: string) =>
  texto
    .toUpperCase()
    .replace(/^AYM-?/, '')
    .replace(/[^A-Z0-9]/g, '');

/** Mis pedidos (FR-018): "En curso" y "Anteriores", filas compactas con una sola etiqueta y búsqueda por código. */
export default function PaginaMisPedidos() {
  const lista = usePaginado(listarMisPedidos, 'mis-pedidos');
  const [busqueda, setBusqueda] = useState('');
  // Si el aviso de Mercado Pago no llegó, se verifica una vez al cargar y se recarga si el pago ya estaba aprobado.
  useAutoVerificarPago(lista.items, () => window.location.reload());

  const filtro = normalizarCodigo(busqueda);
  const visibles = useMemo(
    () =>
      filtro === ''
        ? lista.items
        : lista.items.filter((p) => normalizarCodigo(p.code).includes(filtro)),
    [lista.items, filtro],
  );

  return (
    <Pantalla titulo="Mis pedidos" ancho="max-w-3xl">
      {lista.cargando && <Cargando />}
      {lista.error && (
        <Alerta>
          {lista.error}{' '}
          <Boton
            variante="secundario"
            className="mt-2 h-9"
            onClick={() => window.location.reload()}
          >
            Reintentar
          </Boton>
        </Alerta>
      )}
      {!lista.cargando && !lista.error && lista.items.length === 0 && (
        <EstadoVacio titulo="Todavía no hiciste ningún pedido">
          <EnlaceBoton href="/catalogo" variante="primario">
            Ver el catálogo
          </EnlaceBoton>
        </EstadoVacio>
      )}
      {lista.items.length > 0 && (
        <>
          <Campo
            etiqueta="Buscar por código"
            type="search"
            placeholder="AYM-AB12CD"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            autoComplete="off"
          />
          {visibles.length === 0 ? (
            <Alerta tipo="info">No encontramos un pedido con ese código entre los cargados.</Alerta>
          ) : (
            <ListaPedidos pedidos={visibles} />
          )}
        </>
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
