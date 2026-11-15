import { Body, Controller, Get, HttpCode, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiBody, ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import {
  cambioContrasenaSchema,
  perfilSchema,
  type CambioContrasenaInput,
  type PerfilInput,
  type Usuario,
} from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR, ESQUEMA_USUARIO, esquemaOpenApi } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { CambiarContrasenaUseCase } from '../application/cambiar-contrasena.use-case.js';
import { EditarPerfilUseCase } from '../application/editar-perfil.use-case.js';
import { VerPerfilUseCase } from '../application/ver-perfil.use-case.js';
import { TODOS_LOS_ROLES } from '../domain/rol.js';
import { Roles } from './decorators/roles.decorator.js';
import { UsuarioActual, type UsuarioAutenticado } from './decorators/usuario-actual.decorator.js';
import { aUsuarioDto } from './usuario.dto.js';

/**
 * Perfil propio y cambio de contraseña: cualquier usuario autenticado (FR-031). Ninguna ruta recibe el id de
 * un usuario: todas operan sobre el de la sesión, así que nadie puede leer ni editar el perfil de otro.
 */
@ApiTags('me')
@ApiBearerAuth()
@Roles(...TODOS_LOS_ROLES)
@Controller('me')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
export class MeController {
  constructor(
    private readonly verPerfil: VerPerfilUseCase,
    private readonly editarPerfil: EditarPerfilUseCase,
    private readonly cambiarContrasena: CambiarContrasenaUseCase,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'verPerfil', summary: 'Perfil propio (FR-028)' })
  @ApiResponse({ status: 200, description: 'Perfil', schema: ESQUEMA_USUARIO })
  async ver(@UsuarioActual() actual: UsuarioAutenticado): Promise<Usuario> {
    return aUsuarioDto(await this.verPerfil.ejecutar(actual.id));
  }

  @Patch()
  @ApiOperation({
    operationId: 'editarPerfil',
    summary: 'Edita nombre y teléfono (FR-028)',
    description: '`email` y `role` no se aceptan (400 si se envían).',
  })
  @ApiBody({ schema: esquemaOpenApi(perfilSchema) })
  @ApiResponse({ status: 200, description: 'Perfil actualizado', schema: ESQUEMA_USUARIO })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  async editar(
    @UsuarioActual() actual: UsuarioAutenticado,
    @Body(new ZodValidationPipe(perfilSchema)) body: PerfilInput,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Usuario> {
    return aUsuarioDto(await this.editarPerfil.ejecutar(actual.id, body, ctx));
  }

  @Post('password')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'cambiarContrasena',
    summary: 'Cambia la contraseña indicando la actual (FR-029)',
    description:
      'Mantiene la sesión actual y revoca las demás. Una contraseña actual incorrecta cuenta para el bloqueo de FR-010.',
  })
  @ApiBody({ schema: esquemaOpenApi(cambioContrasenaSchema) })
  @ApiResponse({ status: 204, description: 'Contraseña cambiada' })
  @ApiResponse({
    status: 400,
    description: '`VALIDACION` o `CONTRASENA_ACTUAL_INCORRECTA`',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({
    status: 429,
    description: '`CUENTA_BLOQUEADA_TEMPORALMENTE`',
    schema: ESQUEMA_ERROR,
  })
  async cambiarClave(
    @UsuarioActual() actual: UsuarioAutenticado,
    @Body(new ZodValidationPipe(cambioContrasenaSchema)) body: CambioContrasenaInput,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<void> {
    await this.cambiarContrasena.ejecutar(actual, body, ctx);
  }
}
