import type { INestApplicationContext } from '@nestjs/common';
import { CreadoVia, DIAS_SEMANA, Rol, type Horario } from '@mercado/shared';
import type { ContextoPeticion } from '../common/contexto.js';
import { TRANSACCIONES, type Transacciones } from '../database/transaction.js';
import {
  AUDIT_RECORDER,
  type AuditRecorder,
} from '../modules/audit/application/audit-recorder.port.js';
import {
  PASSWORD_HASHER,
  type PasswordHasher,
} from '../modules/auth/application/ports/password-hasher.js';
import {
  USUARIOS_REPOSITORY,
  type UsuariosRepository,
} from '../modules/auth/application/ports/usuarios.repository.js';
import type { Usuario } from '../modules/auth/domain/usuario.js';
import { AsignarComercianteUseCase } from '../modules/market/application/asociacion/asociacion.use-cases.js';
import type { Actor } from '../modules/market/application/auditar.js';
import {
  AbrirCerrarMiTiendaUseCase,
  EditarMiTiendaUseCase,
} from '../modules/market/application/mis-puestos/mis-puestos.use-cases.js';
import {
  CambiarEstadoPuestoUseCase,
  CrearPuestoUseCase,
  VerPlanoUseCase,
} from '../modules/market/application/puestos/puestos.use-cases.js';
import {
  CrearSectorUseCase,
  ListarSectoresUseCase,
} from '../modules/market/application/sectores/sectores.use-cases.js';

// Datos de demostración del mercado para el Docker de desarrollo (spec 002, T070, research R13):
// 10 sectores con 20 puestos cada uno (200, el tamaño de SC-008) y 5 comerciantes activados con una
// contraseña conocida. Todo pasa por los casos de uso (reglas, historial y auditoría) salvo el alta de
// los comerciantes, que se insertan ya activados como el admin de la semilla (FR-023), para no
// depender del correo de activación. Solo lo usa `seed-mercado-local.ts`, que exige una BD local.

export const CONTRASENA_COMERCIANTES_LOCAL = 'comerciante-local-123';
export const PUESTOS_POR_SECTOR = 20;

export const SECTORES_SEMILLA = [
  { prefijo: 'CAR', nombre: 'Carnes' },
  { prefijo: 'POL', nombre: 'Pollería' },
  { prefijo: 'PES', nombre: 'Pescados y mariscos' },
  { prefijo: 'FRU', nombre: 'Frutas' },
  { prefijo: 'VER', nombre: 'Verduras' },
  { prefijo: 'ABA', nombre: 'Abarrotes' },
  { prefijo: 'LAC', nombre: 'Lácteos y huevos' },
  { prefijo: 'PAN', nombre: 'Panadería' },
  { prefijo: 'COM', nombre: 'Comidas' },
  { prefijo: 'JUG', nombre: 'Juguería' },
] as const;

type EstadoFinal = 'ACTIVO' | 'INACTIVO' | 'SUSPENDIDO';

interface PuestoDeComerciante {
  codigo: string;
  tienda: string;
  estado: EstadoFinal;
  abierta: boolean;
}

/**
 * Comerciantes y sus puestos. El 1 tiene dos puestos (research R13); el 2 tiene uno SUSPENDIDO para
 * ver la tienda en solo lectura (FR-021) y el 3 uno INACTIVO para ver "abrir" deshabilitado.
 */
export const COMERCIANTES_SEMILLA: readonly {
  email: string;
  nombre: string;
  puestos: readonly PuestoDeComerciante[];
}[] = [
  {
    email: 'comerciante1@mercado.local',
    nombre: 'Rosa Quispe',
    puestos: [
      { codigo: 'CAR-01', tienda: 'Carnes Doña Rosa', estado: 'ACTIVO', abierta: true },
      { codigo: 'POL-01', tienda: 'Pollos Doña Rosa', estado: 'ACTIVO', abierta: false },
    ],
  },
  {
    email: 'comerciante2@mercado.local',
    nombre: 'Julio Mamani',
    puestos: [
      { codigo: 'FRU-01', tienda: 'Frutas Don Julio', estado: 'ACTIVO', abierta: true },
      { codigo: 'FRU-02', tienda: 'Frutas Selectas', estado: 'ACTIVO', abierta: true },
      { codigo: 'VER-01', tienda: 'Verduras Don Julio', estado: 'SUSPENDIDO', abierta: false },
    ],
  },
  {
    email: 'comerciante3@mercado.local',
    nombre: 'Carmen Huamán',
    puestos: [
      { codigo: 'PES-01', tienda: 'Pescados Carmencita', estado: 'ACTIVO', abierta: true },
      { codigo: 'PES-02', tienda: 'Mariscos Carmencita', estado: 'INACTIVO', abierta: false },
    ],
  },
  {
    email: 'comerciante4@mercado.local',
    nombre: 'Luis Condori',
    puestos: [
      { codigo: 'ABA-01', tienda: 'Abarrotes Luchito', estado: 'ACTIVO', abierta: true },
      { codigo: 'LAC-01', tienda: 'Lácteos Luchito', estado: 'ACTIVO', abierta: true },
      { codigo: 'PAN-01', tienda: 'Panadería San Luis', estado: 'ACTIVO', abierta: false },
    ],
  },
  {
    email: 'comerciante5@mercado.local',
    nombre: 'Ana Torres',
    puestos: [
      { codigo: 'COM-01', tienda: 'Menú Doña Ana', estado: 'ACTIVO', abierta: true },
      { codigo: 'JUG-01', tienda: 'Jugos Anita', estado: 'ACTIVO', abierta: true },
    ],
  },
];

const codigoPuesto = (prefijo: string, n: number) => `${prefijo}-${String(n).padStart(2, '0')}`;

/** Lunes a sábado de 6:00 a 14:00; domingo de 7:00 a 12:00. */
const HORARIO: Horario = DIAS_SEMANA.map((day) =>
  day === 'DOMINGO'
    ? { day, closed: false, opensAt: '07:00', closesAt: '12:00' }
    : { day, closed: false, opensAt: '06:00', closesAt: '14:00' },
);

const CTX: ContextoPeticion = { ip: null, requestId: 'seed-mercado-local', userAgent: null };

export interface ResumenSemillaMercado {
  sectoresCreados: number;
  puestosCreados: number;
  comerciantesCreados: number;
  asociaciones: number;
  totalPuestos: number;
}

export interface OpcionesSemillaMercado {
  /** Email del admin que figura como actor (lo crea `pnpm dev:seed-admin`). */
  emailAdmin: string;
  salida: (linea: string) => void;
}

/**
 * Idempotente: identifica sectores por nombre, puestos por código y comerciantes por email, y solo
 * crea lo que falta. Asocia un puesto solo si no tiene comerciante y prepara su tienda solo si aún
 * tiene el nombre inicial "Puesto <código>", así que una segunda ejecución no cambia nada ni deshace
 * lo que se haya modificado a mano desde las pantallas.
 */
export async function sembrarMercado(
  app: INestApplicationContext,
  opciones: OpcionesSemillaMercado,
): Promise<ResumenSemillaMercado> {
  const opcionesGet = { strict: false } as const;
  const usuarios = app.get<UsuariosRepository>(USUARIOS_REPOSITORY, opcionesGet);
  const hasher = app.get<PasswordHasher>(PASSWORD_HASHER, opcionesGet);
  const auditoria = app.get<AuditRecorder>(AUDIT_RECORDER, opcionesGet);
  const transacciones = app.get<Transacciones>(TRANSACCIONES, opcionesGet);
  const listarSectores = app.get(ListarSectoresUseCase, opcionesGet);
  const crearSector = app.get(CrearSectorUseCase, opcionesGet);
  const crearPuesto = app.get(CrearPuestoUseCase, opcionesGet);
  const verPlano = app.get(VerPlanoUseCase, opcionesGet);
  const asignar = app.get(AsignarComercianteUseCase, opcionesGet);
  const cambiarEstado = app.get(CambiarEstadoPuestoUseCase, opcionesGet);
  const editarTienda = app.get(EditarMiTiendaUseCase, opcionesGet);
  const abrirCerrar = app.get(AbrirCerrarMiTiendaUseCase, opcionesGet);

  const usuarioAdmin = await usuarios.buscarPorEmail(opciones.emailAdmin);
  if (!usuarioAdmin || usuarioAdmin.rol !== Rol.ADMIN || usuarioAdmin.estado !== 'ACTIVA') {
    throw new Error(
      `No hay un admin activo con el email ${opciones.emailAdmin}. Ejecuta antes "pnpm dev:seed-admin".`,
    );
  }
  const admin: Actor = { id: usuarioAdmin.id, rol: Rol.ADMIN };
  const resumen: ResumenSemillaMercado = {
    sectoresCreados: 0,
    puestosCreados: 0,
    comerciantesCreados: 0,
    asociaciones: 0,
    totalPuestos: 0,
  };

  // 1. Sectores, por nombre.
  const idSector = new Map((await listarSectores.ejecutar()).map((s) => [s.nombre, s.id]));
  for (const { nombre } of SECTORES_SEMILLA) {
    if (idSector.has(nombre)) continue;
    const sector = await crearSector.ejecutar({ name: nombre }, admin, CTX);
    idSector.set(nombre, sector.id);
    resumen.sectoresCreados++;
  }

  // 2. Puestos, por código: 20 por sector, numerados 01 a 20.
  const codigosExistentes = new Set(
    (await verPlano.ejecutar({})).flatMap((s) => s.puestos.map((v) => v.puesto.codigo)),
  );
  for (const { prefijo, nombre } of SECTORES_SEMILLA) {
    for (let n = 1; n <= PUESTOS_POR_SECTOR; n++) {
      const code = codigoPuesto(prefijo, n);
      if (codigosExistentes.has(code)) continue;
      await crearPuesto.ejecutar(
        { code, sectorId: idSector.get(nombre)!, number: String(n).padStart(2, '0') },
        admin,
        CTX,
      );
      resumen.puestosCreados++;
    }
  }

  // 3. Comerciantes activados con la contraseña local, por email.
  const hash = await hasher.hashear(CONTRASENA_COMERCIANTES_LOCAL);
  const comerciantes = new Map<string, Usuario>();
  for (const datos of COMERCIANTES_SEMILLA) {
    const existente = await usuarios.buscarPorEmail(datos.email);
    if (existente) {
      comerciantes.set(datos.email, existente);
      continue;
    }
    const creado = await transacciones.ejecutar(async (tx) => {
      const usuario = await usuarios.insertarSiNoExiste(
        {
          email: datos.email,
          nombre: datos.nombre,
          telefono: '987654321',
          rol: Rol.COMERCIANTE,
          estado: 'ACTIVA',
          passwordHash: hash,
          creadoVia: CreadoVia.SEED,
          creadoPor: null,
          activadoEn: new Date(),
        },
        tx,
      );
      if (usuario) {
        await auditoria.registrar(
          {
            accion: 'USUARIO_CREADO',
            actorId: null,
            actorRol: null,
            entidadTipo: 'USUARIO',
            entidadId: usuario.id,
            resultado: 'OK',
            detalles: { rol: Rol.COMERCIANTE, via: 'seed' },
          },
          tx,
        );
      }
      return usuario;
    });
    comerciantes.set(datos.email, creado ?? (await usuarios.buscarPorEmail(datos.email))!);
    if (creado) resumen.comerciantesCreados++;
  }

  // 4. Asociación, tienda y estado de los puestos de cada comerciante.
  const plano = (await verPlano.ejecutar({})).flatMap((s) => s.puestos);
  const porCodigo = new Map(plano.map((v) => [v.puesto.codigo, v]));
  for (const datos of COMERCIANTES_SEMILLA) {
    const usuario = comerciantes.get(datos.email)!;
    if (usuario.rol !== Rol.COMERCIANTE) {
      opciones.salida(`  ${datos.email} existe con rol ${usuario.rol}: no se le asocian puestos.`);
      continue;
    }
    const comerciante: Actor = { id: usuario.id, rol: Rol.COMERCIANTE };
    for (const p of datos.puestos) {
      const vista = porCodigo.get(p.codigo)!;
      if (vista.puesto.comercianteId !== null) continue;
      const puestoId = vista.puesto.id;

      await asignar.ejecutar(puestoId, { merchantId: usuario.id }, admin, CTX);
      resumen.asociaciones++;
      if (vista.tienda.nombre !== `Puesto ${p.codigo}`) continue;

      // Editar y abrir exige el puesto ACTIVO; después se aplica el estado final.
      await cambiarEstado.ejecutar(puestoId, { status: 'ACTIVO' }, admin, CTX);
      await editarTienda.ejecutar(
        puestoId,
        { name: p.tienda, description: `Datos de demostración (${p.codigo}).`, hours: HORARIO },
        comerciante,
        CTX,
      );
      if (p.abierta) await abrirCerrar.ejecutar(puestoId, { isOpen: true }, comerciante, CTX);
      if (p.estado === 'SUSPENDIDO') {
        await cambiarEstado.ejecutar(
          puestoId,
          { status: 'SUSPENDIDO', reason: 'Suspensión de demostración (semilla local).' },
          admin,
          CTX,
        );
      } else if (p.estado === 'INACTIVO') {
        await cambiarEstado.ejecutar(puestoId, { status: 'INACTIVO' }, admin, CTX);
      }
    }
  }

  resumen.totalPuestos = (await verPlano.ejecutar({})).reduce((n, s) => n + s.puestos.length, 0);
  return resumen;
}
