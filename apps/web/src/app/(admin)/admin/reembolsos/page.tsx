'use client';

import type { EstadoReembolso, ReembolsoAdmin } from '@mercado/shared';
import Link from 'next/link';
import { useState } from 'react';
import { Selector } from '@/components/form/campo';
import { Alerta, Boton, Cargando, Pantalla } from '@/components/ui/ui';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { mensajeDeError } from '@/lib/errores';
import { fechaLima } from '@/lib/formato';
import { listarReembolsosAdmin, reintentarReembolso } from '@/lib/pagos/api';
import { useCarga } from '@/lib/use-carga';

const TIPO: Record<ReembolsoAdmin['tipo'], string> = {
  SUBPEDIDO: 'Puesto rechazado o cancelado',
  ENVIO: 'Envío',
  TOTAL: 'Pedido completo',
  DUPLICADO: 'Pago duplicado',
};

const ESTADO: Record<EstadoReembolso, string> = {
  SOLICITADO: 'Solicitado',
  COMPLETADO: 'Completado',
  FALLIDO: 'Fallido',
};

const CODIGO_ERROR: Record<string, string> = {
  PROVEEDOR_NO_DISPONIBLE: 'Mercado Pago no respondió',
  ERROR: 'Error al devolver el dinero',
};

/** Una fila: monto, tipo, estado y, si está FALLIDO o atascado, el botón "Reintentar". */
function FilaReembolso({
  reembolso,
  alActualizar,
}: {
  reembolso: ReembolsoAdmin;
  alActualizar: () => void;
}) {
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // COMPLETADO no se reintenta; FALLIDO sí, y un SOLICITADO que no se cerró (la API decide si ya es seguro).
  const reintentable = reembolso.estado !== 'COMPLETADO';

  const reintentar = async () => {
    if (enviando) return;
    setEnviando(true);
    setError(null);
    try {
      await reintentarReembolso(reembolso.id);
      alActualizar();
    } catch (e) {
      setError(mensajeDeError(e));
      setEnviando(false);
    }
  };

  return (
    <li
      data-estado-reembolso={reembolso.estado}
      className="flex flex-col gap-2 rounded-xl border border-black/10 p-3 dark:border-white/15"
    >
      <p className="flex flex-wrap items-baseline justify-between gap-2 font-medium">
        <span className="min-w-0 break-words">{TIPO[reembolso.tipo]}</span>
        <span className="tabular-nums">{formatoPrecio(reembolso.montoCents)}</span>
      </p>
      <p className="text-sm break-words text-zinc-600 dark:text-zinc-400">
        {ESTADO[reembolso.estado]} · {fechaLima(reembolso.creadoEn)} · {reembolso.intentos}{' '}
        {reembolso.intentos === 1 ? 'intento' : 'intentos'}
        {reembolso.codigoError
          ? ` · ${CODIGO_ERROR[reembolso.codigoError] ?? reembolso.codigoError}`
          : ''}
      </p>
      <p className="text-xs break-all text-zinc-600 dark:text-zinc-400">
        Pedido{' '}
        <Link href="/admin/pedidos" className="underline">
          {reembolso.pedidoId}
        </Link>
      </p>
      {error && <Alerta>{error}</Alerta>}
      {reintentable && (
        <Boton cargando={enviando} textoCargando="Reintentando…" onClick={() => void reintentar()}>
          Reintentar
        </Boton>
      )}
    </li>
  );
}

/**
 * Reembolsos del admin (spec 008, FR-016): por defecto los FALLIDOS y los solicitados que no se cerraron, con
 * "Reintentar" (misma clave de idempotencia: nunca devuelve el dinero dos veces).
 */
export default function PaginaReembolsos() {
  const [filtro, setFiltro] = useState<EstadoReembolso | ''>('');
  const { datos, error, cargando, recargar } = useCarga(
    () => listarReembolsosAdmin(filtro || undefined),
    `reembolsos-${filtro}`,
  );

  return (
    <Pantalla
      titulo="Reembolsos"
      descripcion="Los reembolsos fallidos o sin cerrar, para reintentarlos."
      ancho="max-w-3xl"
    >
      <Selector
        etiqueta="Mostrar"
        value={filtro}
        onChange={(e) => setFiltro(e.target.value as EstadoReembolso | '')}
        opciones={[
          { valor: '', texto: 'Fallidos y sin cerrar' },
          { valor: 'FALLIDO', texto: 'Fallidos' },
          { valor: 'SOLICITADO', texto: 'Solicitados' },
          { valor: 'COMPLETADO', texto: 'Completados' },
        ]}
      />
      {cargando && <Cargando />}
      {error && <Alerta>{error}</Alerta>}
      {!cargando && !error && datos?.length === 0 && (
        <Alerta tipo="info">No hay reembolsos pendientes de resolver.</Alerta>
      )}
      {datos && datos.length > 0 && (
        <ul className="flex flex-col gap-3">
          {datos.map((r) => (
            <FilaReembolso key={r.id} reembolso={r} alActualizar={recargar} />
          ))}
        </ul>
      )}
    </Pantalla>
  );
}
