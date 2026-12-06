const PASOS = [
  {
    titulo: 'Elige en varios puestos',
    texto: 'Agrega productos de distintos puestos del mercado a un mismo carrito.',
  },
  {
    titulo: 'Paga una sola vez',
    texto: 'Pagas todo junto, con el envío incluido, de forma segura con Mercado Pago.',
  },
  {
    titulo: 'Recibe con tu PIN',
    texto: 'El repartidor recoge en cada puesto y te entrega. Dale tu PIN solo al recibir.',
  },
] as const;

/** «¿Cómo funciona?» en 3 pasos, sobre fondo navy con números en círculo ámbar. Componente de servidor. */
export function ComoFunciona() {
  return (
    <section aria-labelledby="titulo-como-funciona" className="bg-navy text-white">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-6 px-4 py-12">
        <h2 id="titulo-como-funciona" className="titulo-ambar text-2xl font-extrabold">
          ¿Cómo funciona?
        </h2>
        <ol className="grid gap-3 md:grid-cols-3">
          {PASOS.map((p, i) => (
            <li
              key={p.titulo}
              className="flex flex-col gap-2 rounded-tarjeta border border-white/10 bg-white/5 p-5"
            >
              <span className="inline-flex size-9 items-center justify-center rounded-pildora bg-ambar font-extrabold text-ambar-texto">
                {i + 1}
              </span>
              <h3 className="text-lg font-extrabold">{p.titulo}</h3>
              <p className="text-white/80">{p.texto}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
