import { Body, Controller, Delete, Get, HttpCode, Param, Post, Put } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  aperturaTiendaSchema,
  confirmarImagenSchema,
  permisoSubidaSchema,
  tiendaSchema,
  type AperturaTiendaInput,
  type ConfirmarImagenInput,
  type PermisoSubida,
  type PermisoSubidaInput,
  type PuestoPropio,
  type PuestoResumen,
  type Tienda,
  type TiendaInput,
} from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { InvalidaCatalogo } from '../../../common/http/invalidar-catalogo.js';
import { ESQUEMA_ERROR, esquemaOpenApi } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../../auth/presentation/decorators/usuario-actual.decorator.js';
import {
  ConfirmarImagenTiendaUseCase,
  PermisoSubidaImagenTiendaUseCase,
  QuitarImagenTiendaUseCase,
} from '../application/imagen-tienda/imagen-tienda.use-cases.js';
import {
  AbrirCerrarMiTiendaUseCase,
  EditarMiTiendaUseCase,
  ListarMisPuestosUseCase,
  VerMiPuestoUseCase,
} from '../application/mis-puestos/mis-puestos.use-cases.js';
import { aPuestoPropioDto, aPuestoResumenDto, aTiendaDto } from './dto.js';

const PUESTO_AJENO = {
  status: 403,
  description:
    '`ACCESO_DENEGADO`: rol no permitido, o puesto ajeno o inexistente (RB-01). Respuesta idéntica en ' +
    'los dos últimos casos, sin `details`; no hay cambios y se audita.',
  schema: ESQUEMA_ERROR,
};

/** Mis puestos y mi tienda: solo el COMERCIANTE asociado (RB-01, FR-019 a FR-027). */
@ApiTags('me-stalls')
@ApiBearerAuth()
@Roles('COMERCIANTE')
@Controller('me/stalls')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@InvalidaCatalogo()
export class MeStallsController {
  constructor(
    private readonly listarMisPuestos: ListarMisPuestosUseCase,
    private readonly verMiPuesto: VerMiPuestoUseCase,
    private readonly editarMiTienda: EditarMiTiendaUseCase,
    private readonly abrirCerrarMiTienda: AbrirCerrarMiTiendaUseCase,
    private readonly permisoSubidaImagen: PermisoSubidaImagenTiendaUseCase,
    private readonly confirmarImagenTienda: ConfirmarImagenTiendaUseCase,
    private readonly quitarImagenTienda: QuitarImagenTiendaUseCase,
  ) {}

  @Get()
  @ApiOperation({ operationId: 'misPuestos', summary: 'Puestos asociados al comerciante (FR-025)' })
  @ApiResponse({ status: 403, description: '`ACCESO_DENEGADO` (rol)', schema: ESQUEMA_ERROR })
  async listar(@UsuarioActual() comerciante: UsuarioAutenticado): Promise<PuestoResumen[]> {
    return (await this.listarMisPuestos.ejecutar(comerciante)).map(aPuestoResumenDto);
  }

  @Get(':id')
  @ApiOperation({ operationId: 'miPuesto', summary: 'Mi puesto con su tienda (RB-01)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse(PUESTO_AJENO)
  async ver(
    @Param('id') id: string,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<PuestoPropio> {
    return aPuestoPropioDto(await this.verMiPuesto.ejecutar(id, comerciante, ctx));
  }

  @Get(':id/store')
  @ApiOperation({ operationId: 'miTienda', summary: 'Mi tienda (RB-01)' })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse(PUESTO_AJENO)
  async verTienda(
    @Param('id') id: string,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Tienda> {
    const vista = await this.verMiPuesto.ejecutar(id, comerciante, ctx);
    return aTiendaDto(vista.tienda, vista);
  }

  @Put(':id/store')
  @ApiOperation({
    operationId: 'editarMiTienda',
    summary: 'Sustituir nombre, descripción y horario (FR-019 a FR-021, FR-023)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(tiendaSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse(PUESTO_AJENO)
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_SUSPENDIDO`',
    schema: ESQUEMA_ERROR,
  })
  async editar(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(tiendaSchema)) body: TiendaInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Tienda> {
    const vista = await this.editarMiTienda.ejecutar(id, body, comerciante, ctx);
    return aTiendaDto(vista.tienda, vista);
  }

  @Put(':id/store/open')
  @ApiOperation({
    operationId: 'abrirCerrarMiTienda',
    summary: 'Abrir o cerrar mi tienda (FR-021, FR-022)',
    description: 'Pedir el estado que ya tiene responde 200 sin cambios ni auditoría.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(aperturaTiendaSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse(PUESTO_AJENO)
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_NO_ACTIVO` o `PUESTO_SUSPENDIDO`',
    schema: ESQUEMA_ERROR,
  })
  async abrirCerrar(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(aperturaTiendaSchema)) body: AperturaTiendaInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Tienda> {
    const vista = await this.abrirCerrarMiTienda.ejecutar(id, body, comerciante, ctx);
    return aTiendaDto(vista.tienda, vista);
  }

  @Post(':id/store/image/upload-url')
  @HttpCode(200)
  @ApiOperation({
    operationId: 'permisoSubidaImagenTienda',
    summary: 'URL firmada de subida de la imagen de la tienda (spec 003, FR-019)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(permisoSubidaSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse(PUESTO_AJENO)
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_SUSPENDIDO`',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({ status: 503, description: '`SERVICIO_NO_DISPONIBLE`', schema: ESQUEMA_ERROR })
  async permisoImagen(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(permisoSubidaSchema)) body: PermisoSubidaInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<PermisoSubida> {
    return this.permisoSubidaImagen.ejecutar(id, body, comerciante, ctx);
  }

  @Put(':id/store/image')
  @ApiOperation({
    operationId: 'confirmarImagenTienda',
    summary: 'Registra la imagen subida de la tienda y borra la anterior (spec 003, FR-019)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(confirmarImagenSchema) })
  @ApiResponse({
    status: 400,
    description: '`VALIDACION`: ruta ajena o mal formada, objeto inexistente o inválido',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse(PUESTO_AJENO)
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_SUSPENDIDO`',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({ status: 503, description: '`SERVICIO_NO_DISPONIBLE`', schema: ESQUEMA_ERROR })
  async confirmarImagen(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(confirmarImagenSchema)) body: ConfirmarImagenInput,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Tienda> {
    const vista = await this.confirmarImagenTienda.ejecutar(id, body, comerciante, ctx);
    return aTiendaDto(vista.tienda, vista);
  }

  @Delete(':id/store/image')
  @ApiOperation({
    operationId: 'quitarImagenTienda',
    summary: 'Quita la imagen de la tienda y borra su objeto (spec 003, FR-019)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse(PUESTO_AJENO)
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: PUESTO_SUSPENDIDO`',
    schema: ESQUEMA_ERROR,
  })
  async quitarImagen(
    @Param('id') id: string,
    @UsuarioActual() comerciante: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Tienda> {
    const vista = await this.quitarImagenTienda.ejecutar(id, comerciante, ctx);
    return aTiendaDto(vista.tienda, vista);
  }
}
