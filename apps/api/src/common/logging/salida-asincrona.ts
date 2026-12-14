import pino from 'pino';

/**
 * LOG_ASYNC=true (solo pruebas de carga locales): stdout deja de escribirse con escrituras síncronas.
 *
 * Cuando stdout es un archivo, Node lo escribe con fs.writeSync: cada línea de log bloquea el event loop. Aquí
 * se redirige `process.stdout.write` a `pino.destination` asíncrono (SonicBoom), que acumula y escribe por
 * bloques en segundo plano. El formato de las líneas no cambia (las sigue formateando LoggerSeguro, con la
 * misma redacción de secretos). stderr se queda síncrono: los errores salen en el acto. Al salir se vacía el
 * búfer.
 */
export function activarSalidaAsincrona(): void {
  // minLength 0: sin búfer mínimo (no retiene líneas si el proceso se termina); bajo carga SonicBoom agrupa solo
  // lo que llega mientras una escritura está en curso.
  const destino = pino.destination({ dest: 1, sync: false, minLength: 0 });
  const escribir = (
    chunk: string | Uint8Array,
    codificacionOCallback?: BufferEncoding | ((error?: Error | null) => void),
    callback?: (error?: Error | null) => void,
  ): boolean => {
    const ok = destino.write(
      typeof chunk === 'string' ? chunk : Buffer.from(chunk).toString('utf8'),
    );
    const cb = typeof codificacionOCallback === 'function' ? codificacionOCallback : callback;
    cb?.();
    return ok;
  };
  process.stdout.write = escribir as typeof process.stdout.write;
  process.on('exit', () => {
    try {
      destino.flushSync();
    } catch {
      /* el destino ya estaba cerrado */
    }
  });
}
