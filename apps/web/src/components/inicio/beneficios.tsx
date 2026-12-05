import { IconoCarrito, IconoCheck, IconoPuesto } from '@/components/ui/iconos';

const BENEFICIOS = [
  { titulo: 'Varios puestos, un solo pedido', Icono: IconoPuesto },
  { titulo: 'Pago seguro con Mercado Pago', Icono: IconoCheck },
  { titulo: 'Delivery a tu puerta', Icono: IconoCarrito },
] as const;

/** Banda de tres beneficios sobre primario claro, con iconos blancos en círculo primario. Componente de servidor. */
export function Beneficios() {
  return (
    <section aria-label="Beneficios" className="bg-primario-claro">
      <ul className="mx-auto grid w-full max-w-6xl gap-3 px-4 py-6 sm:grid-cols-3">
        {BENEFICIOS.map(({ titulo, Icono }) => (
          <li
            key={titulo}
            className="flex items-center gap-3 rounded-tarjeta border border-borde bg-background p-4 shadow-sm"
          >
            <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-pildora bg-primario text-white">
              <Icono />
            </span>
            <span className="font-bold">{titulo}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
