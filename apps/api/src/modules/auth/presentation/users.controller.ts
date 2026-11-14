import { Body, Controller, Get, HttpCode, Param, Patch, Post, Put, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  altaUsuarioSchema,
  cambioRolSchema,
  correccionUsuarioSchema,
  filtroUsuariosSchema,
  motivoSchema,
  type AltaUsuarioInput,
  type CambioRolInput,
  type CorreccionUsuarioInput,
  type FiltroUsuariosInput,
  type Mensaje,
  type MotivoInput,
  type PaginaUsuarios,
  type Usuario,
  type UsuarioDetalle,
} from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR, ESQUEMA_USUARIO, esquemaOpenApi } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { CambiarRolUseCase } from '../application/cambiar-rol.use-case.js';
import { CorregirUsuarioUseCase } from '../application/corregir-usuario.use-case.js';
import { CrearUsuarioUseCase } from '../application/crear-usuario.use-case.js';
import { ListarUsuariosUseCase } from '../application/listar-usuarios.use-case.js';
import { ReactivarUseCase } from '../application/reactivar.use-case.js';
import { ReenviarActivacionUseCase } from '../application/reenviar-activacion.use-case.js';
import { SuspenderUseCase } from '../application/suspender.use-case.js';
import { VerUsuarioUseCase } from '../application/ver-usuario.use-case.js';
import { Roles } from './decorators/roles.decorator.js';
import { UsuarioActual, type UsuarioAutenticado } from './decorators/usuario-actual.decorator.js';
import { aUsuarioDetalleDto, aUsuarioDto } from './usuario.dto.js';

/** Gestión de usuarios: solo ADMIN (FR-031). */
@ApiTags('users')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('users')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
export class UsersController {
  constructor(
    private readonly listarUsuarios: ListarUsuariosUseCase,
    private readonly verUsuario: VerUsuarioUseCase,
    private readonly crearUsuario: CrearUsuarioUseCase,
    private readonly corregirUsuario: CorregirUsuarioUseCase,
    private readonly cambiarRolUsuario: CambiarRolUseCase,
    private readonly reenviarActivacion: ReenviarActivacionUseCase,
    private readonly suspenderUsuario: SuspenderUseCase,
    private readonly reactivarUsuario: ReactivarUseCase,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'listarUsuarios', summary: 'Lista y busca usuarios (FR-025)' })
  @ApiQuery({ name: 'q', required: false, description: 'Busca en nombre o email' })
  @ApiQuery({
    name: 'role',
    required: false,
    enum: ['CLIENTE', 'COMERCIANTE', 'REPARTIDOR', 'ADMIN'],
  })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['PENDIENTE_ACTIVACION', 'ACTIVA', 'SUSPENDIDA'],
  })
  @ApiQuery({ name: 'page', required: false, schema: { type: 'integer', minimum: 1, default: 1 } })
  @ApiQuery({
    name: 'pageSize',
    required: false,
    schema: { type: 'integer', minimum: 1, maximum: 50, default: 20 },
  })
  @ApiResponse({
    status: 200,
    description: 'Página de usuarios',
    schema: {
      type: 'object',
      required: ['items', 'total', 'page', 'pageSize'],
      properties: {
        items: { type: 'array', items: ESQUEMA_USUARIO },
        total: { type: 'integer' },
        page: { type: 'integer' },
        pageSize: { type: 'integer' },
      },
    },
  })
  async listar(
    @Query(new ZodValidationPipe(filtroUsuariosSchema)) filtro: FiltroUsuariosInput,
  ): Promise<PaginaUsuarios> {
    const pagina = await this.listarUsuarios.ejecutar(filtro);
    return { ...pagina, items: pagina.items.map(aUsuarioDto) };
  }

  @Get(':id')
  @ApiOperation({
    operationId: 'verUsuario',
    summary: 'Detalle de un usuario, con su historial de suspensiones',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 200, description: 'Usuario con `historialEstado`' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  async ver(@Param('id') id: string): Promise<UsuarioDetalle> {
    return aUsuarioDetalleDto(await this.verUsuario.ejecutar(id));
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({
    operationId: 'crearUsuario',
    summary: 'Alta de comerciante, repartidor o admin (FR-021, FR-022)',
    description: 'Crea la cuenta en PENDIENTE_ACTIVACION y encola el correo con el enlace de 72 h.',
  })
  @ApiBody({ schema: esquemaOpenApi(altaUsuarioSchema) })
  @ApiResponse({ status: 201, description: 'Usuario creado', schema: ESQUEMA_USUARIO })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`EMAIL_EN_USO`', schema: ESQUEMA_ERROR })
  async crear(
    @Body(new ZodValidationPipe(altaUsuarioSchema)) body: AltaUsuarioInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Usuario> {
    return aUsuarioDto(await this.crearUsuario.ejecutar(body, actor, ctx));
  }

  @Patch(':id')
  @ApiOperation({
    operationId: 'corregirUsuario',
    summary: 'Corrige nombre, teléfono o (solo si está pendiente) email (FR-025a)',
    description:
      'Cambiar el email invalida el enlace anterior y envía uno nuevo al email corregido.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(correccionUsuarioSchema) })
  @ApiResponse({ status: 200, description: 'Usuario corregido', schema: ESQUEMA_USUARIO })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`EMAIL_EN_USO` o `EMAIL_NO_EDITABLE` (la cuenta ya no está pendiente)',
    schema: ESQUEMA_ERROR,
  })
  async corregir(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(correccionUsuarioSchema)) body: CorreccionUsuarioInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Usuario> {
    return aUsuarioDto(await this.corregirUsuario.ejecutar(id, body, actor, ctx));
  }

  @Put(':id/role')
  @ApiOperation({
    operationId: 'cambiarRol',
    summary: 'Cambia el rol entre COMERCIANTE, REPARTIDOR y ADMIN (FR-024)',
    description: 'Revoca todas las sesiones del usuario.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(cambioRolSchema) })
  @ApiResponse({ status: 200, description: 'Rol cambiado', schema: ESQUEMA_USUARIO })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description:
      '`OPERACION_NO_PERMITIDA` (propio rol, usuario CLIENTE o último admin activo; spec 002, ' +
      'FR-016: `regla: COMERCIANTE_CON_PUESTOS` si es un comerciante con puestos asociados)',
    schema: ESQUEMA_ERROR,
  })
  async cambiarRol(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(cambioRolSchema)) body: CambioRolInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Usuario> {
    return aUsuarioDto(await this.cambiarRolUsuario.ejecutar(id, body.role, actor, ctx));
  }

  @Post(':id/activation-link')
  @HttpCode(202)
  @ApiOperation({
    operationId: 'reenviarActivacion',
    summary: 'Reenvía el enlace de activación (FR-021a)',
    description: 'Solo si la cuenta está PENDIENTE_ACTIVACION. Invalida el enlace anterior.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({
    status: 202,
    description: 'Enlace reenviado (encolado)',
    schema: { type: 'object', required: ['message'], properties: { message: { type: 'string' } } },
  })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`TRANSICION_INVALIDA` (la cuenta no está pendiente)',
    schema: ESQUEMA_ERROR,
  })
  async reenviar(
    @Param('id') id: string,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Mensaje> {
    await this.reenviarActivacion.ejecutar(id, actor, ctx);
    return { message: 'Enviamos un nuevo enlace de activación al email de la cuenta.' };
  }

  @Post(':id/suspension')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'suspenderUsuario',
    summary: 'Suspende la cuenta con motivo (FR-026, FR-027)',
    description:
      'Revoca sesiones e invalida enlaces pendientes; la siguiente petición del usuario recibe 401.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(motivoSchema) })
  @ApiResponse({ status: 200, description: 'Cuenta suspendida', schema: ESQUEMA_USUARIO })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description:
      '`OPERACION_NO_PERMITIDA` (a sí mismo o al último admin activo) o `TRANSICION_INVALIDA` (ya suspendida)',
    schema: ESQUEMA_ERROR,
  })
  async suspender(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(motivoSchema)) body: MotivoInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Usuario> {
    return aUsuarioDto(await this.suspenderUsuario.ejecutar(id, body.reason, actor, ctx));
  }

  @Post(':id/reactivation')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'reactivarUsuario',
    summary: 'Reactiva una cuenta suspendida con motivo (FR-026)',
    description: 'Vuelve a ACTIVA, o a PENDIENTE_ACTIVACION si nunca definió contraseña.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(motivoSchema) })
  @ApiResponse({ status: 200, description: 'Cuenta reactivada', schema: ESQUEMA_USUARIO })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`TRANSICION_INVALIDA` (no está suspendida)',
    schema: ESQUEMA_ERROR,
  })
  async reactivar(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(motivoSchema)) body: MotivoInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Usuario> {
    return aUsuarioDto(await this.reactivarUsuario.ejecutar(id, body.reason, actor, ctx));
  }
}
