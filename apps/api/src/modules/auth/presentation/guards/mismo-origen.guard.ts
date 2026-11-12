import {
  Inject,
  Injectable,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { Request } from 'express';
import { AppException } from '../../../../common/http/app-exception.js';
import { APP_CONFIG } from '../../../../config/config.module.js';
import type { AppConfig } from '../../../../config/env.schema.js';

/**
 * Defensa CSRF de las rutas que usan la cookie de refresh (research R3): además de
 * `SameSite=Lax`, la cabecera `Origin` debe ser exactamente APP_WEB_URL. Sin `Origin` también se
 * rechaza: los navegadores la envían siempre en un POST.
 */
@Injectable()
export class MismoOrigenGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: Pick<AppConfig, 'APP_WEB_URL'>) {}

  canActivate(context: ExecutionContext): boolean {
    const origen = context.switchToHttp().getRequest<Request>().headers.origin;
    if (origen !== this.config.APP_WEB_URL) {
      throw new AppException('ORIGEN_NO_PERMITIDO', 'Origen no permitido.');
    }
    return true;
  }
}

export const MismoOrigen = () => UseGuards(MismoOrigenGuard);
