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
  asignacionSchema,
  cambioEstadoPuestoSchema,
  edicionPuestoSchema,
  ESTADOS_PUESTO,
  filtroPlanoSchema,
  puestoSchema,
  type AsignacionInput,
  type Asociacion,
  type CambioEstadoPuestoInput,
  type EdicionPuestoInput,
  type FiltroPlanoInput,
  type PuestoDetalle,
  type PuestoInput,
  type SectorConPuestos,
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
  CambiarEstadoPuestoUseCase,
  CrearPuestoUseCase,
  EditarPuestoUseCase,
  VerPlanoUseCase,
  VerPuestoUseCase,
} from '../application/puestos/puestos.use-cases.js';
import {
  AsignarComercianteUseCase,
  HistorialAsociacionesUseCase,
} from '../application/asociacion/asociacion.use-cases.js';
import { aAsociacionDto, aPlanoDto, aPuestoDetalleDto } from './dto.js';

/** Puestos, estado y plano digital: solo ADMIN (FR-003 a FR-010, FR-024, FR-027). */
@ApiTags('stalls')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('stalls')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
@InvalidaCatalogo()
export class StallsController {
  constructor(
    private readonly verPlanoUseCase: VerPlanoUseCase,
    private readonly crearPuesto: CrearPuestoUseCase,
    private readonly verPuesto: VerPuestoUseCase,
    private readonly editarPuesto: EditarPuestoUseCase,
    private readonly cambiarEstado: CambiarEstadoPuestoUseCase,
    private readonly asignarComerciante: AsignarComercianteUseCase,
    private readonly historialAsociaciones: HistorialAsociacionesUseCase,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'verPlano',
    summary: 'Plano digital: puestos agrupados por sector (FR-009, FR-010)',
  })
  @ApiQuery({ name: 'sectorId', required: false, schema: { type: 'string', format: 'uuid' } })
  @ApiQuery({ name: 'status', required: false, enum: ESTADOS_PUESTO })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  async verPlano(
    @Query(new ZodValidationPipe(filtroPlanoSchema)) filtro: FiltroPlanoInput,
  ): Promise<SectorConPuestos[]> {
    return aPlanoDto(await this.verPlanoUseCase.ejecutar(filtro));
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({
    operationId: 'crearPuesto',
    summary: 'Alta de puesto INACTIVO con su tienda cerrada (FR-003, FR-005, FR-018)',
  })
  @ApiBody({ schema: esquemaOpenApi(puestoSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO` (sector)', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`CODIGO_EN_USO` o `NUMERO_EN_USO`',
    schema: ESQUEMA_ERROR,
  })
  async crear(
    @Body(new ZodValidationPipe(puestoSchema)) body: PuestoInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<PuestoDetalle> {
    return aPuestoDetalleDto(await this.crearPuesto.ejecutar(body, actor, ctx));
  }

  @Get(':id')
  @ApiOperation({
    operationId: 'verPuesto',
    summary: 'Detalle de cualquier puesto con su tienda (FR-024)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  async ver(@Param('id') id: string): Promise<PuestoDetalle> {
    return aPuestoDetalleDto(await this.verPuesto.ejecutar(id));
  }

  @Patch(':id')
  @ApiOperation({
    operationId: 'editarPuesto',
    summary: 'Mover de sector o cambiar el número; el código no cambia (FR-004)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(edicionPuestoSchema) })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`NUMERO_EN_USO`', schema: ESQUEMA_ERROR })
  async editar(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(edicionPuestoSchema)) body: EdicionPuestoInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<PuestoDetalle> {
    return aPuestoDetalleDto(await this.editarPuesto.ejecutar(id, body, actor, ctx));
  }

  @Put(':id/status')
  @ApiOperation({
    operationId: 'cambiarEstadoPuesto',
    summary: 'Cambio de estado del puesto (FR-005 a FR-007)',
    description: 'Pasar a INACTIVO o SUSPENDIDO cierra la tienda en la misma transacción.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(cambioEstadoPuestoSchema) })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`TRANSICION_INVALIDA` u `OPERACION_NO_PERMITIDA` (`PUESTO_SIN_COMERCIANTE`)',
    schema: ESQUEMA_ERROR,
  })
  async cambiarEstadoPuesto(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(cambioEstadoPuestoSchema)) body: CambioEstadoPuestoInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<PuestoDetalle> {
    return aPuestoDetalleDto(await this.cambiarEstado.ejecutar(id, body, actor, ctx));
  }

  @Put(':id/merchant')
  @ApiOperation({
    operationId: 'asignarComerciante',
    summary: 'Asociar, reasignar o quitar el comerciante del puesto (FR-011 a FR-015)',
    description:
      'Sin comerciante + `merchantId` → asociación. Con comerciante + otro `merchantId` y motivo → ' +
      'reasignación (cierra la tienda). `merchantId: null` y motivo → desasociación (cierra la tienda ' +
      'y pasa un puesto ACTIVO a INACTIVO). Todo en una transacción auditada.',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(asignacionSchema) })
  @ApiResponse({
    status: 400,
    description: '`VALIDACION` (p. ej. falta `reason`)',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({
    status: 404,
    description: '`NO_ENCONTRADO` (puesto o usuario)',
    schema: ESQUEMA_ERROR,
  })
  @ApiResponse({
    status: 409,
    description:
      '`OPERACION_NO_PERMITIDA` con `regla`: `USUARIO_NO_COMERCIANTE`, `COMERCIANTE_SUSPENDIDO`, ' +
      '`MISMO_COMERCIANTE`, `PUESTO_CON_COMERCIANTE` o `PUESTO_SIN_COMERCIANTE`',
    schema: ESQUEMA_ERROR,
  })
  async asignar(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(asignacionSchema)) body: AsignacionInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<PuestoDetalle> {
    return aPuestoDetalleDto(await this.asignarComerciante.ejecutar(id, body, actor, ctx));
  }

  @Get(':id/assignments')
  @ApiOperation({
    operationId: 'historialAsociaciones',
    summary: 'Historial de asociaciones del puesto, la más reciente primero (FR-017)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  async historial(@Param('id') id: string): Promise<Asociacion[]> {
    return (await this.historialAsociaciones.ejecutar(id)).map(aAsociacionDto);
  }
}
