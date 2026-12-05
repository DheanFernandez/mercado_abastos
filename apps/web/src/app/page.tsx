import { Beneficios } from '@/components/inicio/beneficios';
import { BuscadorHero } from '@/components/inicio/buscador-hero';
import { CategoriasCirculos } from '@/components/inicio/categorias-circulos';
import { ComoFunciona } from '@/components/inicio/como-funciona';
import { HeroCarrusel } from '@/components/inicio/hero-carrusel';
import { RecienLlegados } from '@/components/inicio/recien-llegados';
import { SaludoSesion } from '@/components/inicio/saludo-sesion';

/** Portada pública (FR-001, FR-003): hero con buscador, beneficios, categorías, recién llegados y cómo funciona. */
export default function Inicio() {
  return (
    <main className="flex flex-1 flex-col">
      <div className="mx-auto w-full max-w-6xl px-4 py-6">
        <HeroCarrusel>
          <div className="flex max-w-xl flex-col gap-2">
            <h1 className="text-3xl leading-tight font-extrabold tracking-tight sm:text-4xl">
              Todo el mercado en un solo carrito
            </h1>
            <p className="text-white/90">
              Compra en varios puestos y recibe tu pedido en un solo viaje.
            </p>
            <SaludoSesion />
          </div>
          <BuscadorHero />
        </HeroCarrusel>
      </div>
      <Beneficios />
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-10">
        <CategoriasCirculos />
        <RecienLlegados />
      </div>
      <ComoFunciona />
    </main>
  );
}
