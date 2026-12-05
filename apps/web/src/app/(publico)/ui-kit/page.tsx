import { notFound } from 'next/navigation';
import { Alerta, Boton, EstadoBadge, PriceTag, Stepper, Tarjeta, Ticket } from '@/components/ui';

export const metadata = { title: 'Kit de interfaz' };

// Galería de componentes base. Solo existe en desarrollo (en producción responde 404).
export default function UiKit() {
  if (process.env.NODE_ENV === 'production') notFound();
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8">
      <h1 className="text-2xl font-extrabold">Kit de interfaz</h1>
      <Tarjeta>
        <div className="flex flex-wrap gap-2">
          <Boton>Primario</Boton>
          <Boton variante="secundario">Secundario</Boton>
          <Boton variante="peligro">Peligro</Boton>
        </div>
        <Alerta tipo="info">Aviso informativo</Alerta>
        <PriceTag centimos={950} unidad="kg" />
        <Stepper pasos={['Carrito', 'Datos', 'Pago']} actual={1} />
        <div className="flex flex-wrap gap-2">
          <EstadoBadge entrada={{ tipo: 'subpedido', estado: 'PENDIENTE', pago: 'PAGADO' }} />
          <EstadoBadge entrada={{ tipo: 'subpedido', estado: 'LISTO', pago: 'PAGADO' }} />
          <EstadoBadge entrada={{ tipo: 'subpedido', estado: 'ENTREGADO', pago: 'PAGADO' }} />
          <EstadoBadge entrada={{ tipo: 'subpedido', estado: 'CANCELADO', pago: 'PAGADO' }} />
        </div>
      </Tarjeta>
      <Ticket titulo="Pedido" codigo="AYM-7K3M9P">
        <PriceTag centimos={2350} />
      </Ticket>
    </main>
  );
}
