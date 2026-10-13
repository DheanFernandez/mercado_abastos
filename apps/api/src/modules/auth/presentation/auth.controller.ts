import { Body, Controller, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiCookieAuth,
  ApiOperation,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  activarSchema,
  loginSchema,
  registroSchema,
  type ActivarInput,
  type LoginInput,
  type RegistroInput,
  type SesionResponse,
} from '@mercado/shared';
import type { Request, Response } from 'express';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR, ESQUEMA_SESION, esquemaOpenApi } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { APP_CONFIG } from '../../../config/config.module.js';
import type { AppConfig } from '../../../config/env.schema.js';
import type { SesionAbierta } from '../application/abrir-sesion.js';
import { ActivarCuentaUseCase } from '../application/activar-cuenta.use-case.js';
import { IniciarSesionUseCase } from '../application/iniciar-sesion.use-case.js';
import { RELOJ, type Reloj } from '../application/ports/reloj.js';
import { CerrarSesionUseCase } from '../application/cerrar-sesion.use-case.js';
import { RefrescarSesionUseCase } from '../application/refrescar-sesion.use-case.js';
import { RegistrarUseCase } from '../application/registrar.use-case.js';
import { borrarCookieRefresh, nombreCookieRefresh, ponerCookieRefresh } from './cookies.js';
import { Publico } from './decorators/publico.decorator.js';
import { LimitePorIp } from './guards/limite-ip.guard.js';
import { MismoOrigen } from './guards/mismo-origen.guard.js';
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
    private readonly refrescarSesion: RefrescarSesionUseCase,
    private readonly cerrarSesion: CerrarSesionUseCase,
    private readonly activarCuenta: ActivarCuentaUseCase,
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

  @Post('refresh')
  @Publico()
  @LimitePorIp('refresh')
  @MismoOrigen()
  @HttpCode(200)
  @ApiOperation({
    operationId: 'refrescarSesion',
    summary: 'Renueva el access token y rota el refresh token (FR-015)',
  })
  @ApiCookieAuth('refresh')
  @ApiResponse({
    status: 200,
    description: 'Nuevo access token y nueva cookie',
    schema: ESQUEMA_SESION,
    headers: { 'Set-Cookie': { description: COOKIE, schema: { type: 'string' } } },
  })
  @ApiResponse({
    status: 401,
    description: '`SESION_INVALIDA` (borra la cookie) o `REFRESH_ROTADO` (reintentar)',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({ status: 403, description: '`ORIGEN_NO_PERMITIDO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 429, description: '`DEMASIADAS_PETICIONES`', schema: ESQUEMA_ERROR })
  async refresh(
    @Req() req: Request,
    @Contexto() ctx: ContextoPeticion,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SesionResponse> {
    const refreshToken = this.cookieRefresh(req);
    try {
      return this.responder(res, await this.refrescarSesion.ejecutar(refreshToken, ctx));
    } catch (error) {
      // Con SESION_INVALIDA la cookie ya no sirve. Con REFRESH_ROTADO NO se borra: otra pestaña
      // acaba de recibir la cookie nueva y borrarla la dejaría sin sesión.
      if (error instanceof ErrorDominio && error.codigo === 'SESION_INVALIDA') {
        borrarCookieRefresh(res, this.config);
      }
      throw error;
    }
  }

  @Post('logout')
  @Publico()
  @LimitePorIp('logout')
  @MismoOrigen()
  @HttpCode(204)
  @ApiOperation({ operationId: 'cerrarSesion', summary: 'Cierra la sesión actual (FR-013)' })
  @ApiCookieAuth('refresh')
  @ApiBearerAuth()
  @ApiResponse({ status: 204, description: 'Sesión cerrada (idempotente); borra la cookie' })
  @ApiResponse({ status: 403, description: '`ORIGEN_NO_PERMITIDO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 429, description: '`DEMASIADAS_PETICIONES`', schema: ESQUEMA_ERROR })
  async logout(
    @Req() req: Request,
    @Contexto() ctx: ContextoPeticion,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    const accessToken = /^Bearer (\S+)$/.exec(req.headers.authorization ?? '')?.[1];
    await this.cerrarSesion.ejecutar({ refreshToken: this.cookieRefresh(req), accessToken }, ctx);
    borrarCookieRefresh(res, this.config);
  }

  @Post('activate')
  @Publico()
  @LimitePorIp('token')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'activarCuenta',
    summary: 'Activa una cuenta creada por el admin (FR-021)',
    description: 'Define la contraseña, pasa la cuenta a ACTIVA e inicia sesión.',
  })
  @ApiBody({ schema: esquemaOpenApi(activarSchema) })
  @ApiResponse({
    status: 200,
    description: 'Cuenta activada y sesión iniciada',
    schema: ESQUEMA_SESION,
    headers: { 'Set-Cookie': { description: COOKIE, schema: { type: 'string' } } },
  })
  @ApiResponse({
    status: 400,
    description: '`VALIDACION` o `TOKEN_INVALIDO`',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({ status: 429, description: '`DEMASIADAS_PETICIONES`', schema: ESQUEMA_ERROR })
  async activate(
    @Body(new ZodValidationPipe(activarSchema)) body: ActivarInput,
    @Contexto() ctx: ContextoPeticion,
    @Res({ passthrough: true }) res: Response,
  ): Promise<SesionResponse> {
    return this.responder(res, await this.activarCuenta.ejecutar(body, ctx));
  }

  private cookieRefresh(req: Request): string | undefined {
    const valor: unknown = req.cookies?.[nombreCookieRefresh(this.config)];
    return typeof valor === 'string' && valor.length > 0 ? valor : undefined;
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
