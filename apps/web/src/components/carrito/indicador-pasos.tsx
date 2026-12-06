import { Stepper } from '@/components/ui/stepper';

const PASOS = ['Carrito', 'Entrega', 'Pago'] as const;

/** Pasos del flujo de compra: 1 Carrito · 2 Entrega · 3 Pago (el pago ocurre en Mercado Pago). */
export function IndicadorPasos({ paso }: { paso: 'carrito' | 'entrega' }) {
  return <Stepper pasos={PASOS} actual={paso === 'carrito' ? 0 : 1} />;
}
