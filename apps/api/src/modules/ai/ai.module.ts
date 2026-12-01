import { Module } from '@nestjs/common';
import { APP_CONFIG } from '../../config/config.module.js';
import type { AppConfig } from '../../config/env.schema.js';
import { AuthModule } from '../auth/auth.module.js';
import { CATALOGO_DISPONIBLE, CLIENTE_IA, type ClienteIa } from './application/asistente.js';
import { AsistenteComprasUseCase } from './application/asistente.use-case.js';
import { DrizzleCatalogoDisponible } from './infrastructure/catalogo-disponible.repository.js';
import { GeminiCliente } from './infrastructure/gemini.cliente.js';
import { AsistenteController } from './presentation/asistente.controller.js';
import { LimiteAsistenteGuard } from './presentation/limite-asistente.guard.js';

/**
 * Asistente de compras con Gemini (aislado). Sin `GEMINI_API_KEY` no hay cliente de IA: la API arranca igual
 * y el endpoint responde 503. No tiene tablas ni migraciones: solo lee el catálogo.
 */
@Module({
  imports: [AuthModule],
  controllers: [AsistenteController],
  providers: [
    { provide: CATALOGO_DISPONIBLE, useClass: DrizzleCatalogoDisponible },
    {
      provide: CLIENTE_IA,
      inject: [APP_CONFIG],
      useFactory: (config: AppConfig): ClienteIa | null =>
        config.GEMINI_API_KEY
          ? new GeminiCliente(config.GEMINI_API_KEY, config.GEMINI_MODEL ?? 'gemini-3.5-flash-lite')
          : null,
    },
    AsistenteComprasUseCase,
    LimiteAsistenteGuard,
  ],
})
export class AiModule {}
