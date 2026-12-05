import { IconoCarrito, IconoCheck, IconoPuesto } from '@/components/ui/iconos';

const BENEFICIOS = [
  { titulo: 'Varios puestos, un solo pedido', Icono: IconoPuesto },
  { titulo: 'Pago seguro con Mercado Pago', Icono: IconoCheck },
  { titulo: 'Delivery a tu puerta', Icono: IconoCarrito },
] as const;

/** Tres beneficios de comprar aquí. Componente de servidor (todo estático). */
export function Beneficios() {
  return (
    <ul className="grid gap-3 sm:grid-cols-3">
      {BENEFICIOS.map(({ titulo, Icono }) => (
        <li
          key={titulo}
          className="flex items-center gap-3 rounded-tarjeta border border-borde bg-background p-4 shadow-sm"
        >
          <span className="inline-flex size-11 shrink-0 items-center justify-center rounded-pildora bg-primario-claro text-primario">
            <Icono />
          </span>
          <span className="font-bold">{titulo}</span>
        </li>
      ))}
    </ul>
  );
}
