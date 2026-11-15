'use client';

import { ajusteStockSchema, type Producto } from '@mercado/shared';
import { useState } from 'react';
import { Campo } from '@/components/form/campo';
import { useFormulario } from '@/components/form/use-formulario';
import { Alerta, Boton, Tarjeta } from '@/components/ui/ui';
import { ajustarStock } from '@/lib/catalogo/api';
import { formatoStock } from '@/lib/catalogo/precio';

type Props = {
  puestoId: string;
  producto: Producto;
  alCambiar: () => void;
  deshabilitado?: boolean;
};

function FormularioAjuste({
  puestoId,
  producto,
  alGuardar,
  deshabilitado,
}: Omit<Props, 'alCambiar'> & { alGuardar: (huboCambio: boolean) => void }) {
  const porKilo = producto.saleMode === 'POR_KILO';
  const f = useFormulario(
    ajusteStockSchema,
    { stock: producto.stock, reason: '' },
    async (datos) => {
      const nuevo = await ajustarStock(puestoId, producto.id, datos);
      alGuardar(nuevo.stock !== producto.stock);
    },
  );

  return (
    <form onSubmit={f.enviar} noValidate className="flex flex-col gap-4">
      {f.error && <Alerta>{f.error}</Alerta>}
      <Campo
        etiqueta={porKilo ? 'Nuevo stock (kg)' : 'Nuevo stock (unidades)'}
        inputMode={porKilo ? 'decimal' : 'numeric'}
        value={f.valores.stock}
        onChange={f.cambiar('stock')}
        error={f.errores.stock}
        ayuda={porKilo ? 'Hasta 3 decimales, p. ej. 8.500.' : 'Número entero.'}
        disabled={deshabilitado}
      />
      <Campo
        etiqueta="Motivo del ajuste"
        value={f.valores.reason}
        onChange={f.cambiar('reason')}
        error={f.errores.reason}
        ayuda="De 5 a 200 caracteres, p. ej. merma o reposición."
        disabled={deshabilitado}
      />
      <Boton
        type="submit"
        disabled={deshabilitado}
        cargando={f.enviando}
        textoCargando="Guardando…"
      >
        Ajustar stock
      </Boton>
    </form>
  );
}

/** Ajuste de stock con motivo obligatorio (FR-012). La cantidad lleva la unidad del modo de venta. */
export function AjusteStock({ puestoId, producto, alCambiar, deshabilitado = false }: Props) {
  const [mensaje, setMensaje] = useState<string | null>(null);
  return (
    <Tarjeta>
      <h2 className="text-lg font-semibold">Stock</h2>
      <p>
        Hay <strong>{formatoStock(producto.stock, producto.saleMode)}</strong>.
      </p>
      {mensaje && <Alerta tipo="ok">{mensaje}</Alerta>}
      {/* Se remonta con cada stock nuevo: el formulario vuelve a partir de lo guardado y sin motivo. */}
      <FormularioAjuste
        key={producto.stock}
        puestoId={puestoId}
        producto={producto}
        deshabilitado={deshabilitado}
        alGuardar={(huboCambio) => {
          setMensaje(huboCambio ? 'Stock actualizado.' : 'El stock ya era ese: no hubo cambios.');
          alCambiar();
        }}
      />
    </Tarjeta>
  );
}
