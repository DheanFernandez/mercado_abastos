import { Module } from '@nestjs/common';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.schema.js';
import { EMAIL_SENDER, type EmailSender } from './application/email-sender.port.js';
import { COLA_CORREO, EncolarCorreo } from './application/encolar-correo.js';
import { BrevoEmailSender } from './infrastructure/brevo-email-sender.js';
import { BullmqColaCorreo } from './infrastructure/bullmq-correo.queue.js';
import { BuzonLocalCorreos } from './infrastructure/buzon-local-correos.js';
import { ConsoleEmailSender } from './infrastructure/console-email-sender.js';

/** Correo transaccional (research R7). Los demás módulos solo usan `EncolarCorreo`. */
@Module({
  providers: [
    {
      provide: EMAIL_SENDER,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): EmailSender =>
        config.EMAIL_PROVIDER === 'brevo'
          ? new BrevoEmailSender(config)
          : new ConsoleEmailSender(
              new BuzonLocalCorreos({
                EMAIL_PROVIDER: config.EMAIL_PROVIDER,
                // El valor real, no el que `parseEnv` pone por defecto (`development`): sin NODE_ENV no se escribe.
                NODE_ENV: process.env.NODE_ENV,
              }),
            ),
    },
    {
      provide: COLA_CORREO,
      inject: [APP_CONFIG, EMAIL_SENDER],
      useFactory: (config: AppConfig, sender: EmailSender) =>
        new BullmqColaCorreo(config.REDIS_URL, sender),
    },
    EncolarCorreo,
  ],
  exports: [EncolarCorreo],
})
export class NotificationsModule {}
