/** Sustituye cualquier URL (que puede llevar usuario y contraseña) por `[redactado]`. */
export function redactSecrets(message: string): string {
  return message.replace(/[a-z][a-z0-9+.-]*:\/\/[^\s)'"\]]+/gi, '[redactado]');
}
