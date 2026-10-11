import { Body, Controller, HttpCode, Inject, Post, Res } from '@nestjs/common';
import { ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  loginSchema,
  registroSchema,
  type LoginInput,
  type RegistroInput,
  type SesionResponse,
} from '@mercado/shared';
import type { Response } from 'express';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR, ESQUEMA_SESION, esquemaOpenApi } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import type { SesionAbierta } from '../application/abrir-sesion.js';
import { IniciarSesionUseCase } from '../application/iniciar-sesion.use-case.js';
import { RELOJ, type Reloj } from '../application/ports/reloj.js';
import { RegistrarUseCase } from '../application/registrar.use-case.js';
import { ponerCookieRefresh } from './cookies.js';
import { Publico } from './decorators/publico.decorator.js';
import { LimitePorIp } from './guards/limite-ip.guard.js';
import { aUsuarioDto } from './usuario.dto.js';

const COOKIE =
  '`__Secure-mr_rt=<token>; HttpOnly; Secure; SameSite=Lax; Path=/api/v1/auth; Max-Age=<hasta el vencimiento absoluto>`';

/** Registro, sesión, recuperación y activación (visitantes). Contrato: contracts/openapi.yaml. */
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly registrarCuenta: RegistrarUseCase,
    private readonly iniciarSesion: IniciarSesionUseCase,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(RELOJ) private readonly reloj: Reloj,
  ) {}

  @Post('register')
  @Publico()
  @LimitePorIp('registro')
  @HttpCode(201)
  @ApiOperation({ operationId: 'registrar', summary: 'Registro de cliente (FR-004 a FR-007)' })
  @ApiBody({ schema: esquemaOpenApi(registroSchema) })
  @ApiResponse({
    status: 201,
    description: 'Cuenta creada y sesión iniciada',
    schema: ESQUEMA_SESION,
    headers: { 'Set-Cookie': { description: COOKIE, schema: { type: 'string' } } },
  })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`EMAIL_EN_USO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 429, description: '`DEMASIADAS_PETICIONES`', schema: ESQUEMA_ERROR })
  async register(
    @Body(new ZodValidationPipe(registroSchema)) body: RegistroInput,
    @Contexto() ctx: ContextoPeticion,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SesionResponse> {
    return this.responder(res, await this.registrarCuenta.ejecutar(body, ctx));
  }

  @Post('login')
  @Publico()
  @LimitePorIp('login')
  @HttpCode(200)
  @ApiOperation({ operationId: 'iniciarSesion', summary: 'Inicio de sesión (FR-008 a FR-012)' })
  @ApiBody({ schema: esquemaOpenApi(loginSchema) })
  @ApiResponse({
    status: 200,
    description: 'Sesión iniciada',
    schema: ESQUEMA_SESION,
    headers: { 'Set-Cookie': { description: COOKIE, schema: { type: 'string' } } },
  })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 401, description: '`CREDENCIALES_INVALIDAS`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 403, description: '`CUENTA_SUSPENDIDA`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 429,
    description: '`CUENTA_BLOQUEADA_TEMPORALMENTE` o `DEMASIADAS_PETICIONES`',
    schema: ESQUEMA_ERROR,
  })
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Contexto() ctx: ContextoPeticion,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SesionResponse> {
    return this.responder(res, await this.iniciarSesion.ejecutar(body, ctx));
  }

  private responder(res: Response, sesion: SesionAbierta): SesionResponse {
    ponerCookieRefresh(res, this.config, sesion.refreshToken, sesion.venceEn, this.reloj.ahora());
    return {
      accessToken: sesion.accessToken,
      expiresIn: sesion.expiraEnSegundos,
      user: aUsuarioDto(sesion.usuario),
    };
  }
}
