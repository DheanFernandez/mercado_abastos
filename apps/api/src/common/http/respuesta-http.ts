/**
 * Operaciones sobre la respuesta HTTP que funcionan con los dos adaptadores de NestJS (HTTP_ADAPTER):
 * Express (`Response`: setHeader, json, headersSent) y Fastify (`FastifyReply`: header, send, sent). Con
 * Express hacen exactamente lo mismo que antes (setHeader / status().json()).
 */
interface RespuestaFlexible {
  setHeader?: (nombre: string, valor: string | number | readonly string[]) => unknown;
  header?: (nombre: string, valor: string) => unknown;
  status: (codigo: number) => RespuestaFlexible;
  json?: (cuerpo: unknown) => unknown;
  send: (cuerpo?: unknown) => unknown;
  headersSent?: boolean;
  sent?: boolean;
}

export function ponerCabecera(res: unknown, nombre: string, valor: string): void {
  const r = res as RespuestaFlexible;
  if (typeof r.setHeader === 'function') r.setHeader(nombre, valor);
  else r.header?.(nombre, valor);
}

export function cabecerasEnviadas(res: unknown): boolean {
  const r = res as RespuestaFlexible;
  return Boolean(r.headersSent ?? r.sent);
}

/** Express: `status().json()`; Fastify: `status().send()` (serializa el objeto a JSON). */
export function enviarJson(res: unknown, estado: number, cuerpo: unknown): void {
  const r = (res as RespuestaFlexible).status(estado);
  if (typeof r.json === 'function') r.json(cuerpo);
  else r.send(cuerpo);
}
