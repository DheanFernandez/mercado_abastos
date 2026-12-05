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

/** "¿Cómo funciona?" en 3 pasos. Componente de servidor. */
export function ComoFunciona() {
  return (
    <section aria-labelledby="titulo-como-funciona" className="flex flex-col gap-4">
      <h2 id="titulo-como-funciona" className="text-2xl font-extrabold">
        ¿Cómo funciona?
      </h2>
      <ol className="grid gap-3 md:grid-cols-3">
        {PASOS.map((p, i) => (
          <li
            key={p.titulo}
            className="flex flex-col gap-2 rounded-tarjeta border border-borde bg-superficie p-5"
          >
            <span className="inline-flex size-9 items-center justify-center rounded-pildora bg-primario font-extrabold text-white">
              {i + 1}
            </span>
            <h3 className="text-lg font-extrabold">{p.titulo}</h3>
            <p className="text-secundario">{p.texto}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
