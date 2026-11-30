'use client';

import Link from 'next/link';
import { useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Alerta, Boton, Cargando, EstadoVacio, Pantalla } from '@/components/ui/ui';
import { formatoPrecio } from '@/lib/catalogo/precio';
import { verDashboard } from '@/lib/dashboard/api';
import { useCarga } from '@/lib/use-carga';

// Colores del tema (globals.css): azul principal y acentos verde y naranja.
const AZUL = '#0b78c8';
const VERDE = '#22a06b';
const NARANJA = '#f59e0b';
const EJE = '#6b7280';
const REJILLA = '#e5e7eb';

/** Hoy en Lima (AAAA-MM-DD) menos N días. */
const diaLima = (desfaseDias = 0): string =>
  new Date(Date.now() - 5 * 3_600_000 - desfaseDias * 86_400_000).toISOString().slice(0, 10);

/** "2026-11-29" → "29/11". */
const diaCorto = (dia: string): string => `${dia.slice(8, 10)}/${dia.slice(5, 7)}`;

const soles = (centimos: number): string => formatoPrecio(centimos);
const solesEje = (centimos: number): string => `S/ ${Math.round(centimos / 100)}`;
const recortar = (texto: string, max = 16): string =>
  texto.length > max ? `${texto.slice(0, max - 1)}…` : texto;

const ROTULO_ESTADO: Record<string, string> = {
  ENTREGADO: 'Entregados',
  EN_REPARTO: 'En reparto',
  PAGADO: 'Pagados',
  PENDIENTE_PAGO: 'Pendientes de pago',
  RECHAZADO_PAGO: 'Pago rechazado',
  EXPIRADO: 'Expirados',
  REEMBOLSADO_PARCIAL: 'Reembolso parcial',
  REEMBOLSADO: 'Reembolsados',
  NO_APLICA: 'Sin cobro en línea',
};

function Kpi({
  etiqueta,
  valor,
  acento,
  prueba,
}: {
  etiqueta: string;
  valor: string;
  acento: 'azul' | 'verde' | 'naranja';
  prueba: string;
}) {
  const borde = { azul: 'border-l-marca', verde: 'border-l-verde', naranja: 'border-l-naranja' }[
    acento
  ];
  return (
    <div
      className={`flex flex-col gap-0.5 rounded-tarjeta border border-borde border-l-[3px] ${borde} p-3 shadow-tarjeta`}
    >
      <span className="text-sm text-secundario">{etiqueta}</span>
      <span className="text-xl font-semibold tabular-nums" data-testid={prueba}>
        {valor}
      </span>
    </div>
  );
}

function Grafico({
  titulo,
  vacio,
  children,
}: {
  titulo: string;
  vacio: boolean;
  children: ReactNode;
}) {
  return (
    <section
      aria-label={titulo}
      className="flex flex-col gap-2 rounded-tarjeta border border-borde p-3 shadow-tarjeta"
    >
      <h2 className="text-base font-semibold">{titulo}</h2>
      {vacio ? (
        <p className="py-10 text-center text-sm text-secundario">Sin datos en este periodo.</p>
      ) : (
        <div className="h-64 w-full">{children}</div>
      )}
    </section>
  );
}

const montoTooltip = (valor: unknown): string => soles(Number(valor ?? 0));

/** Inicio del admin: indicadores del mercado en un rango de fechas (solo lectura). */
export default function InicioAdmin() {
  const [dias, setDias] = useState<7 | 30>(7);
  const desde = diaLima(dias - 1);
  const hasta = diaLima();
  const { datos, error, cargando, recargar } = useCarga(
    () => verDashboard(desde, hasta),
    `${desde}|${hasta}`,
  );

  return (
    <Pantalla
      titulo="Inicio"
      descripcion="Cómo va el mercado: ventas, pedidos y lo que más se mueve."
      ancho="max-w-5xl"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div role="group" aria-label="Periodo" className="flex gap-2">
          {([7, 30] as const).map((n) => (
            <Boton
              key={n}
              variante={dias === n ? 'primario' : 'secundario'}
              className="h-10"
              aria-pressed={dias === n}
              onClick={() => setDias(n)}
            >
              Últimos {n} días
            </Boton>
          ))}
        </div>
        <Link
          href="/admin/resumen"
          className="text-sm font-semibold text-primario underline"
          data-testid="enlace-resumen"
        >
          Ver Resumen operativo →
        </Link>
      </div>

      {error && (
        <div className="flex flex-col gap-2">
          <Alerta>{error}</Alerta>
          <Boton variante="secundario" onClick={recargar}>
            Reintentar
          </Boton>
        </div>
      )}
      {cargando && !datos && <Cargando texto="Cargando indicadores…" filas={4} />}

      {datos && (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Kpi
              etiqueta="Ventas cobradas"
              valor={soles(datos.ventasCents)}
              acento="azul"
              prueba="kpi-ventas"
            />
            <Kpi
              etiqueta="Pedidos"
              valor={String(datos.pedidosTotal)}
              acento="verde"
              prueba="kpi-pedidos"
            />
            <Kpi
              etiqueta="Ticket promedio"
              valor={soles(datos.ticketPromedioCents)}
              acento="naranja"
              prueba="kpi-ticket"
            />
            <Kpi
              etiqueta="Entregados"
              valor={String(datos.entregados)}
              acento="verde"
              prueba="kpi-entregados"
            />
          </div>

          <Grafico titulo="Ventas por día" vacio={datos.ventasCents === 0}>
            <ResponsiveContainer width="100%" height="100%">
              <LineChart
                data={datos.ventasPorDia}
                margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
              >
                <CartesianGrid stroke={REJILLA} vertical={false} />
                <XAxis
                  dataKey="dia"
                  tickFormatter={diaCorto}
                  tick={{ fill: EJE, fontSize: 12 }}
                  interval="preserveStartEnd"
                  minTickGap={16}
                />
                <YAxis
                  tickFormatter={solesEje}
                  tick={{ fill: EJE, fontSize: 12 }}
                  width={64}
                  allowDecimals={false}
                />
                <Tooltip
                  formatter={(v) => [montoTooltip(v), 'Ventas']}
                  labelFormatter={(d) => diaCorto(String(d))}
                />
                <Line
                  type="monotone"
                  dataKey="totalCents"
                  stroke={AZUL}
                  strokeWidth={2.5}
                  dot={dias === 7}
                />
              </LineChart>
            </ResponsiveContainer>
          </Grafico>

          <div className="grid gap-4 md:grid-cols-2">
            <Grafico
              titulo="Top 5 productos (monto vendido)"
              vacio={datos.topProductos.length === 0}
            >
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={datos.topProductos}
                  layout="vertical"
                  margin={{ top: 4, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid stroke={REJILLA} horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={solesEje}
                    tick={{ fill: EJE, fontSize: 12 }}
                  />
                  <YAxis
                    type="category"
                    dataKey="nombre"
                    tickFormatter={(n: string) => recortar(n)}
                    tick={{ fill: EJE, fontSize: 12 }}
                    width={110}
                  />
                  <Tooltip formatter={(v) => [montoTooltip(v), 'Vendido']} />
                  <Bar dataKey="montoCents" fill={VERDE} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Grafico>

            <Grafico titulo="Top 5 puestos (monto liquidado)" vacio={datos.topPuestos.length === 0}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={datos.topPuestos}
                  layout="vertical"
                  margin={{ top: 4, right: 12, left: 0, bottom: 0 }}
                >
                  <CartesianGrid stroke={REJILLA} horizontal={false} />
                  <XAxis
                    type="number"
                    tickFormatter={solesEje}
                    tick={{ fill: EJE, fontSize: 12 }}
                  />
                  <YAxis
                    type="category"
                    dataKey="codigo"
                    tick={{ fill: EJE, fontSize: 12 }}
                    width={64}
                  />
                  <Tooltip
                    formatter={(v) => [montoTooltip(v), 'Liquidado']}
                    labelFormatter={(codigo) => {
                      const p = datos.topPuestos.find((x) => x.codigo === codigo);
                      return p ? `${p.codigo} · ${p.nombre}` : String(codigo);
                    }}
                  />
                  <Bar dataKey="liquidadoCents" fill={NARANJA} radius={[0, 4, 4, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </Grafico>
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            <section
              aria-label="Pedidos por estado"
              className="flex flex-col gap-2 rounded-tarjeta border border-borde p-3 shadow-tarjeta"
            >
              <h2 className="text-base font-semibold">Pedidos por estado</h2>
              {datos.pedidosPorEstado.length === 0 ? (
                <EstadoVacio titulo="Sin pedidos en este periodo" />
              ) : (
                <ul className="flex flex-col divide-y divide-borde text-sm">
                  {datos.pedidosPorEstado.map((e) => (
                    <li key={e.estado} className="flex justify-between py-1.5">
                      <span>{ROTULO_ESTADO[e.estado] ?? e.estado}</span>
                      <span className="font-semibold tabular-nums">{e.cantidad}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <section
              aria-label="Ganancia de repartidores"
              className="flex flex-col justify-center gap-1 rounded-tarjeta border border-borde border-l-[3px] border-l-verde p-4 shadow-tarjeta-verde"
            >
              <h2 className="text-base font-semibold">Ganancia de repartidores</h2>
              <p className="text-2xl font-semibold tabular-nums" data-testid="kpi-ganancia">
                {soles(datos.gananciaRepartidoresCents)}
              </p>
              <p className="text-sm text-secundario">
                Envío de los {datos.entregados} pedidos entregados en el periodo.
              </p>
            </section>
          </div>
        </>
      )}
    </Pantalla>
  );
}
