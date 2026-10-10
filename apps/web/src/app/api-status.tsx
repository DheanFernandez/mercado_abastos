'use client';

import type { DependencyCheck, ReadinessStatus } from '@mercado/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

const API_URL = process.env.NEXT_PUBLIC_API_URL?.replace(/\/$/, '');

/** Tiempo máximo por intento. El arranque en frío de Render puede tardar casi un minuto. */
const REQUEST_TIMEOUT_MS = 10_000;
const RETRY_DELAY_MS = 5_000;
/** Intentos mientras el servidor despierta (~2,5 min en total). */
const MAX_ATTEMPTS = 10;

type State =
  | { kind: 'checking' }
  | { kind: 'waking'; attempt: number }
  | { kind: 'done'; result: ReadinessStatus }
  | { kind: 'unreachable' }
  | { kind: 'unexpected'; status: number };

function isReadiness(body: unknown): body is ReadinessStatus {
  const value = body as ReadinessStatus | null;
  return Boolean(value?.checks?.database && value.checks.redis);
}

export function ApiStatus() {
  const [state, setState] = useState<State>({ kind: 'checking' });
  const runId = useRef(0);

  const check = useCallback(async () => {
    if (!API_URL) return;
    const id = ++runId.current;
    setState({ kind: 'checking' });

    for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt++) {
      try {
        const response = await fetch(`${API_URL}/health/ready`, {
          cache: 'no-store',
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        });
        if (id !== runId.current) return;
        const body: unknown = await response.json().catch(() => null);
        if (isReadiness(body)) {
          setState({ kind: 'done', result: body });
        } else {
          setState({ kind: 'unexpected', status: response.status });
        }
        return;
      } catch {
        // Timeout o error de red: lo normal mientras Render despierta la instancia.
        if (id !== runId.current) return;
        if (attempt === MAX_ATTEMPTS) break;
        setState({ kind: 'waking', attempt });
        await new Promise((resolve) => setTimeout(resolve, RETRY_DELAY_MS));
        if (id !== runId.current) return;
      }
    }
    setState({ kind: 'unreachable' });
  }, []);

  useEffect(() => {
    // Primera comprobación al montar; cancela los reintentos pendientes al desmontar.
    const runs = runId;
    const timer = setTimeout(() => void check(), 0);
    return () => {
      clearTimeout(timer);
      runs.current++;
    };
  }, [check]);

  if (!API_URL) {
    return (
      <Panel>
        <Message tone="error">
          Falta <code className="font-mono">NEXT_PUBLIC_API_URL</code> al compilar la web.
        </Message>
      </Panel>
    );
  }

  const busy = state.kind === 'checking' || state.kind === 'waking';
  const result = state.kind === 'done' ? state.result : undefined;

  return (
    <Panel>
      <ul className="divide-y divide-black/10 dark:divide-white/10">
        <Row label="API" check={apiCheck(state)} pending={busy} />
        <Row label="Base de datos" check={result?.checks.database} pending={busy} />
        <Row label="Redis" check={result?.checks.redis} pending={busy} />
      </ul>

      <div aria-live="polite" className="min-h-6 text-sm">
        {state.kind === 'checking' && <Message>Comprobando…</Message>}
        {state.kind === 'waking' && (
          <Message>
            Despertando el servidor… (intento {state.attempt + 1} de {MAX_ATTEMPTS})
          </Message>
        )}
        {state.kind === 'done' && state.result.status === 'ok' && (
          <Message tone="ok">Todo funciona.</Message>
        )}
        {state.kind === 'done' && state.result.status !== 'ok' && (
          <Message tone="error">La API responde, pero alguna dependencia falla.</Message>
        )}
        {state.kind === 'unreachable' && (
          <Message tone="error">No se pudo contactar con la API.</Message>
        )}
        {state.kind === 'unexpected' && (
          <Message tone="error">Respuesta inesperada de la API (HTTP {state.status}).</Message>
        )}
      </div>

      <button
        type="button"
        onClick={() => void check()}
        disabled={busy}
        className="h-11 w-full rounded-lg bg-foreground font-medium text-background transition-opacity disabled:opacity-50"
      >
        {busy ? 'Comprobando…' : 'Volver a comprobar'}
      </button>
    </Panel>
  );
}

function apiCheck(state: State): DependencyCheck | undefined {
  if (state.kind === 'done') return { status: 'ok', latencyMs: 0 };
  if (state.kind === 'unreachable' || state.kind === 'unexpected') {
    return { status: 'error', latencyMs: 0 };
  }
  return undefined;
}

function Panel({ children }: { children: React.ReactNode }) {
  return (
    <section className="flex w-full flex-col gap-4 rounded-2xl border border-black/10 p-4 dark:border-white/15">
      {children}
    </section>
  );
}

function Row({
  label,
  check,
  pending = false,
}: {
  label: string;
  check?: DependencyCheck;
  pending?: boolean;
}) {
  const ok = check?.status === 'ok';
  const color = !check ? 'bg-zinc-400' : ok ? 'bg-green-600' : 'bg-red-600';
  const text = !check ? (pending ? 'comprobando' : '—') : ok ? 'ok' : 'error';
  const showLatency = check && label !== 'API';

  return (
    <li className="flex items-center justify-between gap-3 py-3">
      <span className="flex items-center gap-3">
        <span
          aria-hidden
          className={`size-3 shrink-0 rounded-full ${color} ${pending && !check ? 'animate-pulse' : ''}`}
        />
        <span className="font-medium">{label}</span>
      </span>
      <span
        className={`font-mono text-sm ${!check ? 'text-zinc-500' : ok ? 'text-green-700 dark:text-green-400' : 'text-red-700 dark:text-red-400'}`}
      >
        {text}
        {showLatency ? ` · ${check.latencyMs} ms` : ''}
      </span>
    </li>
  );
}

function Message({
  children,
  tone = 'neutral',
}: {
  children: React.ReactNode;
  tone?: 'neutral' | 'ok' | 'error';
}) {
  const color =
    tone === 'ok'
      ? 'text-green-700 dark:text-green-400'
      : tone === 'error'
        ? 'text-red-700 dark:text-red-400'
        : 'text-zinc-600 dark:text-zinc-400';
  return <p className={color}>{children}</p>;
}
