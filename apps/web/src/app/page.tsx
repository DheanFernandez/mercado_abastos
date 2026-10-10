import { ApiStatus } from './api-status';

export default function Home() {
  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center gap-6 px-4 py-10">
      <header className="flex flex-col gap-2">
        <p className="text-sm font-medium uppercase tracking-wide text-zinc-500">
          Día 1 · Despliegue
        </p>
        <h1 className="text-2xl font-semibold leading-tight sm:text-3xl">
          Plataforma Multivendedor para un Mercado de Abastos
        </h1>
        <p className="text-zinc-600 dark:text-zinc-400">Estado de los servicios en este entorno.</p>
      </header>
      <ApiStatus />
    </main>
  );
}
