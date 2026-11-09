import { Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { redactSecrets } from '../../../common/redact.js';
import type { ColaRecuperacion } from '../application/ports/cola-recuperacion.js';
import type { ProcesarRecuperacionUseCase } from '../application/procesar-recuperacion.use-case.js';

export const NOMBRE_COLA_RECUPERACION = 'recuperacion';

/** Contenido del trabajo: solo el email normalizado (research R4). */
export interface TrabajoRecuperacion {
  email: string;
}

// Research R4: 5 intentos con espera exponencial desde 30 s. Los trabajos llevan un email, así que
// se descartan pronto: 1 h los completados y 24 h los fallidos (para poder revisarlos).
export const OPCIONES_TRABAJO_RECUPERACION = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 30_000 },
  removeOnComplete: { age: 3_600 },
  removeOnFail: { age: 86_400 },
} as const;

/** Segundos de espera bloqueante con la cola vacía: pocas órdenes a Upstash, sin añadir latencia. */
const DRAIN_DELAY_SEGUNDOS = 60;

/**
 * Cola BullMQ `recuperacion` con su worker en el mismo proceso de la API, igual que la cola de correo
 * (research R7): el productor usa una conexión que falla rápido (sin cola offline) y el worker, una
 * con reintentos ilimitados, como exige BullMQ. El estado vive en Redis, no en el proceso.
 */
export class BullmqColaRecuperacion
  implements ColaRecuperacion, OnModuleInit, OnApplicationShutdown
{
  private readonly logger = new Logger(BullmqColaRecuperacion.name);
  private conexionCola?: Redis;
  private conexionWorker?: Redis;
  private cola?: Queue<TrabajoRecuperacion>;
  private worker?: Worker<TrabajoRecuperacion>;

  constructor(
    private readonly redisUrl: string,
    private readonly procesar: ProcesarRecuperacionUseCase,
  ) {}

  onModuleInit(): void {
    this.conexionCola = new Redis(this.redisUrl, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
    });
    this.conexionWorker = new Redis(this.redisUrl, { maxRetriesPerRequest: null });
    this.cola = new Queue<TrabajoRecuperacion>(NOMBRE_COLA_RECUPERACION, {
      connection: this.conexionCola,
    });
    this.worker = new Worker<TrabajoRecuperacion>(
      NOMBRE_COLA_RECUPERACION,
      (job: Job<TrabajoRecuperacion>) => this.procesar.ejecutar(job.data.email),
      { connection: this.conexionWorker, drainDelay: DRAIN_DELAY_SEGUNDOS },
    );

    const avisar = (origen: string) => (error: Error) =>
      this.logger.warn(`${origen}: ${redactSecrets(error.message || error.name)}`);
    this.cola.on('error', avisar('cola de recuperación'));
    this.worker.on('error', avisar('worker de recuperación'));
    // Sin el email: el trabajo solo se identifica por su id.
    this.worker.on('failed', (job, error) =>
      this.logger.warn(
        `Recuperación ${job?.id ?? '?'} falló (intento ${job?.attemptsMade ?? '?'}): ${redactSecrets(error.message)}`,
      ),
    );
  }

  async agregar(email: string): Promise<void> {
    if (!this.cola) throw new Error('La cola de recuperación no está iniciada');
    await this.cola.add('recuperar', { email }, OPCIONES_TRABAJO_RECUPERACION);
  }

  /** Trabajos esperando, en curso o con espera de reintento (pruebas y diagnóstico). */
  async trabajosPendientes(): Promise<number> {
    if (!this.cola) return 0;
    const cuentas = await this.cola.getJobCounts('waiting', 'active', 'delayed', 'prioritized');
    return Object.values(cuentas).reduce((suma, n) => suma + n, 0);
  }

  async onApplicationShutdown(): Promise<void> {
    // Cierre forzado, como la cola de correo: un cierre ordenado se cuelga si Redis no responde. Si
    // había un trabajo en curso, BullMQ lo recupera como "estancado" y se repite, y repetirlo es seguro
    // (emite un enlace nuevo, que invalida el anterior).
    await Promise.allSettled([this.worker?.close(true), this.cola?.close()]);
    this.conexionCola?.disconnect();
    this.conexionWorker?.disconnect();
  }
}
