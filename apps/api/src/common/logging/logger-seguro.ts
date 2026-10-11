import { ConsoleLogger, type LogLevel } from '@nestjs/common';
import { redactarValor, redactSecrets } from '../redact.js';

/**
 * Logger de NestJS que redacta secretos antes de escribir (FR-037, SC-008): contraseñas, tokens,
 * cookies, cabeceras Authorization y URLs con credenciales, en mensajes, parámetros y trazas.
 * Se usa en `main.ts`; las pruebas lo extienden para capturar lo que se escribiría.
 */
export class LoggerSeguro extends ConsoleLogger {
  protected override printMessages(
    messages: unknown[],
    context?: string,
    logLevel?: LogLevel,
    writeStreamType?: 'stdout' | 'stderr',
    errorStack?: unknown,
    params?: Record<string, unknown>,
  ): void {
    this.escribir(
      messages.map(redactarValor),
      context,
      logLevel,
      writeStreamType,
      errorStack === undefined ? undefined : redactarValor(errorStack),
      params === undefined ? undefined : (redactarValor(params) as Record<string, unknown>),
    );
  }

  protected override printStackTrace(stack: string): void {
    this.escribirPila(stack ? redactSecrets(stack) : stack);
  }

  /** Recibe los mensajes ya redactados. */
  protected escribir(
    messages: unknown[],
    context?: string,
    logLevel?: LogLevel,
    writeStreamType?: 'stdout' | 'stderr',
    errorStack?: unknown,
    params?: Record<string, unknown>,
  ): void {
    super.printMessages(messages, context, logLevel, writeStreamType, errorStack, params);
  }

  protected escribirPila(stack: string): void {
    super.printStackTrace(stack);
  }
}
