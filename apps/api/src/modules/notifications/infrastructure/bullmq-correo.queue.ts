import { Logger, type OnApplicationShutdown, type OnModuleInit } from '@nestjs/common';
import { Queue, Worker, type Job } from 'bullmq';
import { Redis } from 'ioredis';
import { redactSecrets } from '../../../common/redact.js';
import type { Correo, EmailSender } from '../application/email-sender.port.js';
import type { ColaCorreo } from '../application/encolar-correo.js';

export const NOMBRE_COLA = 'email';

// Research R7: 5 intentos con espera exponencial desde 30 s; el enlace con token no se queda en
// Redis más de lo necesario.
const OPCIONES_TRABAJO = {
  attempts: 5,
  backoff: { type: 'exponential', delay: 30_000 },
  removeOnComplete: true,
  removeOnFail: { age: 86_400 },
} as const;

/** Segundos de espera bloqueante con la cola vacía: pocas órdenes a Upstash, sin añadir latencia. */
const DRAIN_DELAY_SEGUNDOS = 60;

/**
 * Cola BullMQ `email` con su worker en el mismo proceso de la API. El productor usa una conexión
 * que falla rápido (sin cola offline); el worker, una con reintentos ilimitados, como exige BullMQ.
 */
export class BullmqColaCorreo implements ColaCorreo, OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(BullmqColaCorreo.name);
  private conexionCola?: Redis;
  private conexionWorker?: Redis;
  private cola?: Queue<Correo>;
  private worker?: Worker<Correo>;

  constructor(
    private readonly redisUrl: string,
    private readonly sender: EmailSender,
  ) {}

  onModuleInit(): void {
    this.conexionCola = new Redis(this.redisUrl, {
      enableOfflineQueue: false,
      maxRetriesPerRequest: 1,
      connectTimeout: 1000,
    });
    this.conexionWorker = new Redis(this.redisUrl, { maxRetriesPerRequest: null });
    this.cola = new Queue<Correo>(NOMBRE_COLA, { connection: this.conexionCola });
    this.worker = new Worker<Correo>(NOMBRE_COLA, (job) => this.procesar(job), {
      connection: this.conexionWorker,
      drainDelay: DRAIN_DELAY_SEGUNDOS,
    });

    const avisar = (origen: string) => (error: Error) =>
      this.logger.warn(`${origen}: ${redactSecrets(error.message || error.name)}`);
    this.cola.on('error', avisar('cola de correo'));
    this.worker.on('error', avisar('worker de correo'));
    this.worker.on('failed', (job, error) =>
      this.logger.warn(
        `Correo ${job?.id ?? '?'} falló (intento ${job?.attemptsMade ?? '?'}): ${redactSecrets(error.message)}`,
      ),
    );
  }

  async agregar(correo: Correo): Promise<void> {
    if (!this.cola) throw new Error('La cola de correo no está iniciada');
    await this.cola.add('enviar', correo, OPCIONES_TRABAJO);
  }

  async onApplicationShutdown(): Promise<void> {
    await Promise.allSettled([this.worker?.close(true), this.cola?.close()]);
    this.conexionCola?.disconnect();
    this.conexionWorker?.disconnect();
  }

  private async procesar(job: Job<Correo>): Promise<void> {
    await this.sender.enviar(job.data);
  }
}
