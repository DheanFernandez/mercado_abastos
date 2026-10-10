import type { HealthStatus } from '@mercado/shared';

const expectedApiHealth: HealthStatus = { status: 'ok' };

export default function Home() {
  return (
    <main className="flex flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
      <h1 className="text-3xl font-semibold">Mercado de Abastos</h1>
      <p className="text-zinc-600 dark:text-zinc-400">
        Plataforma multivendedor — estructura base (Día 0).
      </p>
      <code className="rounded bg-black/5 px-2 py-1 font-mono text-sm dark:bg-white/10">
        GET /health → {JSON.stringify(expectedApiHealth)}
      </code>
    </main>
  );
}
