import { Body, Controller, Delete, Get, HttpCode, Param, Patch, Post } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBody,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  edicionSectorSchema,
  sectorSchema,
  type EdicionSectorInput,
  type Sector,
  type SectorInput,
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
  CrearSectorUseCase,
  EditarSectorUseCase,
  EliminarSectorUseCase,
  ListarSectoresUseCase,
} from '../application/sectores/sectores.use-cases.js';
import { aSectorDto } from './dto.js';

/** Sectores del mercado: solo ADMIN (FR-001, FR-002, FR-027). */
@ApiTags('sectors')
@ApiBearerAuth()
@Roles('ADMIN')
@Controller('sectors')
@ApiResponse({
  status: 401,
  description: '`NO_AUTENTICADO` o `SESION_INVALIDA`',
  schema: ESQUEMA_ERROR,
})
@ApiResponse({ status: 403, description: '`ACCESO_DENEGADO`', schema: ESQUEMA_ERROR })
export class SectorsController {
  constructor(
    private readonly listarSectores: ListarSectoresUseCase,
    private readonly crearSector: CrearSectorUseCase,
    private readonly editarSector: EditarSectorUseCase,
    private readonly eliminarSector: EliminarSectorUseCase,
  ) {}

  @Get()
  @ApiOperation({
    operationId: 'listarSectores',
    summary: 'Sectores por nombre con su número de puestos',
  })
  async listar(): Promise<Sector[]> {
    return (await this.listarSectores.ejecutar()).map(aSectorDto);
  }

  @Post()
  @HttpCode(201)
  @ApiOperation({ operationId: 'crearSector', summary: 'Alta de sector (FR-001)' })
  @ApiBody({ schema: esquemaOpenApi(sectorSchema) })
  @ApiResponse({ status: 400, description: '`VALIDACION`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`NOMBRE_EN_USO`', schema: ESQUEMA_ERROR })
  async crear(
    @Body(new ZodValidationPipe(sectorSchema)) body: SectorInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Sector> {
    return aSectorDto(await this.crearSector.ejecutar(body, actor, ctx));
  }

  @Patch(':id')
  @ApiOperation({
    operationId: 'editarSector',
    summary: 'Renombrar o cambiar la descripción (FR-001)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiBody({ schema: esquemaOpenApi(edicionSectorSchema) })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({ status: 409, description: '`NOMBRE_EN_USO`', schema: ESQUEMA_ERROR })
  async editar(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(edicionSectorSchema)) body: EdicionSectorInput,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<Sector> {
    return aSectorDto(await this.editarSector.ejecutar(id, body, actor, ctx));
  }

  @Delete(':id')
  @HttpCode(204)
  @ApiOperation({
    operationId: 'eliminarSector',
    summary: 'Eliminar un sector sin puestos (FR-002)',
  })
  @ApiParam({ name: 'id', format: 'uuid' })
  @ApiResponse({ status: 404, description: '`NO_ENCONTRADO`', schema: ESQUEMA_ERROR })
  @ApiResponse({
    status: 409,
    description: '`OPERACION_NO_PERMITIDA` con `regla: SECTOR_CON_PUESTOS`',
    schema: ESQUEMA_ERROR,
  })
  async eliminar(
    @Param('id') id: string,
    @UsuarioActual() actor: UsuarioAutenticado,
    @Contexto() ctx: ContextoPeticion,
  ): Promise<void> {
    await this.eliminarSector.ejecutar(id, actor, ctx);
  }
}
