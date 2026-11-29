'use client';

import { rechazoSchema, type Subpedido } from '@mercado/shared';
import { useState } from 'react';
import { CampoMotivo } from '@/components/market/formulario-motivo';
import { Alerta, Boton } from '@/components/ui/ui';
import { mensajeDeError } from '@/lib/errores';
import {
  aceptarSubpedido,
  entregarSubpedido,
  marcarSubpedidoListo,
  rechazarSubpedido,
} from '@/lib/pedidos/api';

type Accion = 'aceptar' | 'listo' | 'entregar' | 'rechazar';

/**
 * Acciones del comerciante sobre un subpedido según su estado (FR-013, spec 008): PENDIENTE → marcar LISTO
 * directo, aceptar ("en preparación", opcional) o rechazar con motivo; ACEPTADO → marcar listo o rechazar;
 * LISTO → entregar. Rechazar un subpedido pagado reembolsa su subtotal al cliente. La API decide si la transición
 * es válida; si otro cambió el estado, se muestra su mensaje.
 */
export function AccionesSubpedido({
  subpedido,
  alActualizar,
}: {
  subpedido: Subpedido;
  alActualizar: (subpedido: Subpedido) => void;
}) {
  const [enCurso, setEnCurso] = useState<Accion | null>(null);
  const [rechazando, setRechazando] = useState(false);
  const [motivo, setMotivo] = useState('');
  const [errorMotivo, setErrorMotivo] = useState<string | undefined>();
  const [error, setError] = useState<string | null>(null);

  const ejecutar = async (accion: Accion, llamada: () => Promise<Subpedido>) => {
    if (enCurso) return;
    setEnCurso(accion);
    setError(null);
    try {
      alActualizar(await llamada());
      setRechazando(false);
    } catch (e) {
      setError(mensajeDeError(e));
    } finally {
      setEnCurso(null);
    }
  };

  const rechazar = () => {
    const valido = rechazoSchema.safeParse({ reason: motivo });
    if (!valido.success) {
      setErrorMotivo(valido.error.issues[0]?.message ?? 'Escribe el motivo.');
      return;
    }
    setErrorMotivo(undefined);
    void ejecutar('rechazar', () => rechazarSubpedido(subpedido.id, valido.data.reason));
  };

  const { status, id } = subpedido;
  if (status !== 'PENDIENTE' && status !== 'ACEPTADO' && status !== 'LISTO') return null;
  // Un pedido reembolsado por completo es de solo lectura (el historial se conserva, spec 008, FR-012).
  if (subpedido.orderPaymentStatus === 'REEMBOLSADO') return null;
  const puedeRechazar = status === 'PENDIENTE' || status === 'ACEPTADO';

  return (
    <div className="flex flex-col gap-2">
      {error && <Alerta>{error}</Alerta>}
      {puedeRechazar && !rechazando && (
        <div className="flex flex-wrap gap-2">
          <Boton
            className="flex-1"
            cargando={enCurso === 'listo'}
            textoCargando="Guardando…"
            disabled={enCurso !== null}
            onClick={() => void ejecutar('listo', () => marcarSubpedidoListo(id))}
          >
            Marcar listo
          </Boton>
          {status === 'PENDIENTE' && (
            <Boton
              className="flex-1"
              variante="secundario"
              cargando={enCurso === 'aceptar'}
              textoCargando="Aceptando…"
              disabled={enCurso !== null}
              onClick={() => void ejecutar('aceptar', () => aceptarSubpedido(id))}
            >
              Aceptar
            </Boton>
          )}
          <Boton
            className="flex-1"
            variante="secundario"
            disabled={enCurso !== null}
            onClick={() => setRechazando(true)}
          >
            Rechazar
          </Boton>
        </div>
      )}
      {status === 'PENDIENTE' && !rechazando && (
        <p className="text-xs text-zinc-600 dark:text-zinc-400">
          &ldquo;Aceptar&rdquo; la deja en preparación; puedes marcarla lista directamente.
        </p>
      )}
      {puedeRechazar && rechazando && (
        <div className="flex flex-col gap-2">
          <CampoMotivo
            etiqueta="Motivo del rechazo"
            value={motivo}
            onChange={setMotivo}
            error={errorMotivo}
            maximo={200}
          />
          <p className="text-xs text-zinc-600 dark:text-zinc-400">
            Se devuelve el stock y, si el cliente ya pagó, se le reembolsa este puesto.
          </p>
          <Boton
            variante="peligro"
            cargando={enCurso === 'rechazar'}
            textoCargando="Rechazando…"
            onClick={rechazar}
          >
            Confirmar rechazo
          </Boton>
          <Boton
            variante="secundario"
            disabled={enCurso !== null}
            onClick={() => setRechazando(false)}
          >
            Volver
          </Boton>
        </div>
      )}
      {status === 'ACEPTADO' && !rechazando && (
        <p className="text-xs text-zinc-600 dark:text-zinc-400">En preparación.</p>
      )}
      {status === 'LISTO' && (
        <Boton
          cargando={enCurso === 'entregar'}
          textoCargando="Guardando…"
          onClick={() => void ejecutar('entregar', () => entregarSubpedido(id))}
        >
          Entregar
        </Boton>
      )}
    </div>
  );
}
