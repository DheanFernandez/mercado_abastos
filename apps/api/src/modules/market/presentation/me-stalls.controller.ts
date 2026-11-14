import { Body, Controller, Get, Param, Put } from '@nestjs/common';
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
  tiendaSchema,
  type AperturaTiendaInput,
  type PuestoPropio,
  type PuestoResumen,
  type Tienda,
  type TiendaInput,
} from '@mercado/shared';
import { Contexto, type ContextoPeticion } from '../../../common/http/contexto-peticion.js';
import { ESQUEMA_ERROR, esquemaOpenApi } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { Roles } from '../../auth/presentation/decorators/roles.decorator.js';
import {
  UsuarioActual,
  type UsuarioAutenticado,
} from '../../auth/presentation/decorators/usuario-actual.decorator.js';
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
export class MeStallsController {
  constructor(
    private readonly listarMisPuestos: ListarMisPuestosUseCase,
    private readonly verMiPuesto: VerMiPuestoUseCase,
    private readonly editarMiTienda: EditarMiTiendaUseCase,
    private readonly abrirCerrarMiTienda: AbrirCerrarMiTiendaUseCase,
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
}
