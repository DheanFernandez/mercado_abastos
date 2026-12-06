/** Icono del logo: puesto con toldo azul sobre mostrador, y canasta con asa verde. Decorativo. */
export function IconoMarca({ className = 'size-8' }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
      <path
        d="M3 12h26l-2 5a4 4 0 0 1-3.7 2.5A4 4 0 0 1 19.7 17a4 4 0 0 1-3.7 2.5A4 4 0 0 1 12.3 17a4 4 0 0 1-3.7 2.5A4 4 0 0 1 5 17z"
        fill="#3ba9f5"
      />
      <path d="M6 20v10h20V20" fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
      <path
        d="M11 12 13 5h6l2 7"
        fill="none"
        stroke="#22a06b"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Logo completo para la franja negra: icono + "Ayacucho" blanco + "Market" en azul de marca. */
export function LogoMarca({ tono = 'oscuro' }: { tono?: 'oscuro' | 'claro' }) {
  return (
    <span className="inline-flex items-center gap-2">
      <IconoMarca />
      <span
        className={`text-lg font-extrabold tracking-tight ${tono === 'oscuro' ? 'text-white' : 'text-navy'}`}
      >
        Ayacucho<span className={tono === 'oscuro' ? 'text-[#3ba9f5]' : 'text-marca'}>Market</span>
      </span>
    </span>
  );
}
