import { Rol } from '@mercado/shared';
import type { ReactNode } from 'react';

export type Panel = 'cliente' | 'comerciante' | 'repartidor' | 'admin';

const TEXTOS: Record<Panel, { titulo: string; detalle: string }> = {
  cliente: { titulo: 'Compra en todo el mercado', detalle: 'Frutas, verduras, carnes y más' },
  comerciante: { titulo: 'Panel de tu puesto', detalle: 'Productos, stock y pedidos' },
  repartidor: { titulo: 'Panel de entregas', detalle: 'Compra en los puestos y entrega' },
  admin: { titulo: 'Administración', detalle: 'Puestos, usuarios y pagos' },
};

/** Fondo suave por panel: tinte muy claro; la ilustración va aparte, con baja opacidad. */
const FONDO: Record<Panel, string> = {
  cliente: 'from-primario-suave to-verde-suave',
  comerciante: 'from-naranja-suave to-primario-suave',
  repartidor: 'from-verde-suave to-primario-suave',
  admin: 'from-primario-suave to-superficie',
};

export function panelDe(rol: Rol | null): Panel {
  if (rol === Rol.COMERCIANTE) return 'comerciante';
  if (rol === Rol.REPARTIDOR) return 'repartidor';
  if (rol === Rol.ADMIN) return 'admin';
  return 'cliente';
}

const Lienzo = ({ children }: { children: ReactNode }) => (
  <svg
    viewBox="0 0 360 96"
    preserveAspectRatio="xMaxYMax meet"
    className="h-full w-auto"
    aria-hidden="true"
    focusable="false"
  >
    {children}
  </svg>
);

/** Cliente: tres puestos de mercado con toldo y cajones de frutas y verduras. */
function IlustracionCliente() {
  const toldo = (x: number, a: string, b: string) => (
    <g key={x}>
      <path d={`M${x} 26h96l6 16H${x - 6}z`} fill={a} />
      {[0, 1, 2, 3].map((i) => (
        <path key={i} d={`M${x + i * 24 + 12} 26h12l-2 16H${x + i * 24 + 8}z`} fill={b} />
      ))}
      <path d={`M${x + 4} 42v38M${x + 92} 42v38`} stroke="#9ca3af" strokeWidth="3" />
      <rect x={x + 2} y="64" width="92" height="22" rx="3" fill="#d6b88a" />
    </g>
  );
  const frutas: [number, string][] = [
    [24, '#e5484d'],
    [44, '#f59e0b'],
    [64, '#22a06b'],
    [140, '#22a06b'],
    [160, '#e5484d'],
    [180, '#f59e0b'],
    [256, '#f59e0b'],
    [276, '#22a06b'],
    [296, '#e5484d'],
  ];
  return (
    <Lienzo>
      {toldo(8, '#22a06b', '#ffffff')}
      {toldo(124, '#f59e0b', '#ffffff')}
      {toldo(240, '#3ba9f5', '#ffffff')}
      {frutas.map(([x, c]) => (
        <circle key={x} cx={x} cy="60" r="8" fill={c} />
      ))}
      <path d="M0 87h360" stroke="#9ca3af" strokeWidth="2" />
    </Lienzo>
  );
}

/** Comerciante: fachada de un puesto con toldo, letrero, vitrina y puerta. */
function IlustracionComerciante() {
  return (
    <Lienzo>
      <rect
        x="150"
        y="30"
        width="190"
        height="56"
        fill="#ffffff"
        stroke="#9ca3af"
        strokeWidth="2"
      />
      <path d="M142 30h206l-8-22H150z" fill="#f59e0b" />
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <path key={i} d={`M${158 + i * 24} 8h12l-3 22h-8z`} fill="#ffffff" opacity="0.85" />
      ))}
      <rect x="196" y="36" width="98" height="14" rx="3" fill="#3ba9f5" />
      <rect x="164" y="56" width="70" height="30" fill="#eaf5fd" stroke="#9ca3af" strokeWidth="2" />
      <circle cx="184" cy="72" r="7" fill="#22a06b" />
      <circle cx="206" cy="74" r="6" fill="#e5484d" />
      <rect x="262" y="54" width="36" height="32" fill="#d6b88a" />
      <circle cx="292" cy="72" r="2" fill="#111827" />
      <rect x="310" y="60" width="22" height="26" rx="2" fill="#22a06b" />
      <path d="M130 87h220" stroke="#9ca3af" strokeWidth="2" />
    </Lienzo>
  );
}

/** Repartidor: moto de delivery con caja trasera y líneas de velocidad. */
function IlustracionRepartidor() {
  return (
    <Lienzo>
      <path
        d="M150 40h40M130 54h50M160 68h30"
        stroke="#3ba9f5"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <rect x="200" y="22" width="52" height="38" rx="5" fill="#f59e0b" />
      <path d="M200 36h52" stroke="#ffffff" strokeWidth="2" />
      <path
        d="M252 54h30l16 18h18"
        fill="none"
        stroke="#111827"
        strokeWidth="5"
        strokeLinejoin="round"
      />
      <path d="M268 40l12 14" stroke="#111827" strokeWidth="4" strokeLinecap="round" />
      <path
        d="M258 64h38l6-12"
        fill="none"
        stroke="#3ba9f5"
        strokeWidth="6"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <rect x="236" y="56" width="34" height="9" rx="4" fill="#111827" />
      <circle cx="232" cy="76" r="12" fill="#ffffff" stroke="#111827" strokeWidth="5" />
      <circle cx="316" cy="76" r="12" fill="#ffffff" stroke="#111827" strokeWidth="5" />
      <circle cx="262" cy="42" r="6" fill="#22a06b" />
      <path d="M262 48v10" stroke="#22a06b" strokeWidth="5" strokeLinecap="round" />
    </Lienzo>
  );
}

/** Admin: panel con barras, línea de tendencia y un indicador circular. */
function IlustracionAdmin() {
  const barras: [number, number, string][] = [
    [168, 40, '#3ba9f5'],
    [192, 28, '#3ba9f5'],
    [216, 48, '#22a06b'],
    [240, 20, '#3ba9f5'],
    [264, 36, '#f59e0b'],
  ];
  return (
    <Lienzo>
      <rect
        x="150"
        y="8"
        width="196"
        height="78"
        rx="8"
        fill="#ffffff"
        stroke="#9ca3af"
        strokeWidth="2"
      />
      {barras.map(([x, h, c]) => (
        <rect key={x} x={x} y={78 - h} width="14" height={h} rx="2" fill={c} />
      ))}
      <path
        d="M166 50l26-10 24 12 24-24 24 14"
        fill="none"
        stroke="#111827"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <circle cx="318" cy="32" r="16" fill="none" stroke="#eaf5fd" strokeWidth="8" />
      <path d="M318 16a16 16 0 0 1 14 24" fill="none" stroke="#22a06b" strokeWidth="8" />
      <rect x="296" y="60" width="38" height="5" rx="2" fill="#e5e7eb" />
      <rect x="296" y="70" width="26" height="5" rx="2" fill="#e5e7eb" />
    </Lienzo>
  );
}

const ILUSTRACION: Record<Panel, () => ReactNode> = {
  cliente: IlustracionCliente,
  comerciante: IlustracionComerciante,
  repartidor: IlustracionRepartidor,
  admin: IlustracionAdmin,
};

/**
 * Cabecera con la identidad de cada panel. La ilustración es propia (SVG), va a la derecha con baja
 * opacidad y sin capturar toques, para no tapar el contenido.
 */
export function BannerRol({ panel }: { panel: Panel }) {
  const Ilustracion = ILUSTRACION[panel];
  const t = TEXTOS[panel];
  return (
    <div
      data-panel={panel}
      className={`relative overflow-hidden border-b border-borde bg-gradient-to-r ${FONDO[panel]}`}
    >
      <div className="pointer-events-none absolute inset-y-0 right-0 flex w-full items-end justify-end opacity-40 sm:opacity-60">
        <div className="h-full pr-2 sm:pr-[max(1rem,calc((100vw-64rem)/2))]">
          <Ilustracion />
        </div>
      </div>
      <div className="relative mx-auto flex h-16 w-full max-w-5xl flex-col justify-center px-4 sm:h-20">
        <p className="text-base leading-tight font-semibold sm:text-lg">{t.titulo}</p>
        <p className="text-sm text-secundario">{t.detalle}</p>
      </div>
    </div>
  );
}
