import { Controller, Get, Param, Query } from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiQuery,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import {
  filtroUsuariosSchema,
  type FiltroUsuariosInput,
  type PaginaUsuarios,
  type UsuarioDetalle,
} from '@mercado/shared';
import { ESQUEMA_ERROR, ESQUEMA_USUARIO } from '../../../common/http/openapi.js';
import { ZodValidationPipe } from '../../../common/validation/zod.pipe.js';
import { ListarUsuariosUseCase } from '../application/listar-usuarios.use-case.js';
import { VerUsuarioUseCase } from '../application/ver-usuario.use-case.js';
import { Roles } from './decorators/roles.decorator.js';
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
}
