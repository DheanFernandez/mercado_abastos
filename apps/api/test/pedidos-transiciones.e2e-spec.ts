import { ACCIONES_SUBPEDIDO, type AccionSubpedido, type EstadoSubpedido } from '@mercado/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { derivarEstadoPedido } from '../src/modules/orders/domain/estado-pedido.js';
import {
  devuelveStock,
  ESTADOS_FINALES,
  resolverTransicion,
  type RolDeTransicion,
} from '../src/modules/orders/domain/transiciones.js';
import {
  cambiarEstadoSql,
  conectar,
  crearPedidoSql,
  esError,
  insertarCategoria,
  insertarProducto,
  insertarPuesto,
  insertarUsuario,
  stockDe,
  subpedidosDe,
} from './setup/pedidos-sql.js';
import {
  entregarComoRepartidor,
  marcarPagado,
  pinDe,
  recogerApi,
  repartidor,
  tomarApi,
} from './setup/entregas.js';
import { entregarApi } from './setup/entregas.js';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedidoDeDos,
  stockEnBd,
  subpedidoDe,
  type EscenarioPedidos,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// T044 — VIII: la máquina de estados del subpedido está escrita dos veces (dominio TypeScript y función SQL
// `cambiar_estado_subpedido`). Esta prueba ejecuta TODAS las combinaciones contra la función SQL y las
// compara con `transiciones.ts`: si alguien cambia una sola, falla.

const ESTADOS: EstadoSubpedido[] = [
  'PENDIENTE',
  'ACEPTADO',
  'LISTO',
  'RECOGIDO',
  'ENTREGADO',
  'CANCELADO',
  'RECHAZADO',
];
// Spec 009: ENTREGAR ya no es una acción del comerciante; se sigue probando para comprobar que la función SQL la rechaza.
const ACCIONES = [...ACCIONES_SUBPEDIDO, 'ENTREGAR'] as unknown as AccionSubpedido[];
const ROLES: RolDeTransicion[] = ['CLIENTE', 'COMERCIANTE'];

const sql = conectar();

describe('VIII matriz exhaustiva de transiciones: SQL contra dominio', () => {
  afterAll(async () => {
    await sql.end();
  });

  // Un pedido de 1 puesto y 1 unidad por celda de la matriz. El estado de partida se fija por SQL (la
  // matriz prueba la función, no el camino hasta el estado). El stock arranca en 1000.
  async function celda(estado: EstadoSubpedido) {
    const cliente = await insertarUsuario(sql, 'CLIENTE');
    const puesto = await insertarPuesto(sql);
    const categoria = await insertarCategoria(sql);
    const producto = await insertarProducto(sql, puesto.id, categoria, {
      sale_mode: 'POR_UNIDAD',
      presentation: 'unidad',
      stock: '1000',
    });
    const creado = await crearPedidoSql(sql, cliente, [{ product_id: producto, quantity: '4' }]);
    if (esError(creado)) throw new Error(`No se pudo crear el pedido: ${creado.codigo}`);
    const [sub] = await subpedidosDe(sql, creado.order_id);
    if (estado !== 'PENDIENTE') {
      await sql`update sub_orders set status = ${estado},
                  reason = ${estado === 'RECHAZADO' ? 'Motivo fijado por la prueba' : null}
                where id = ${sub!.id}`;
    }
    return { cliente, comerciante: puesto.comercianteId, producto, subId: sub!.id };
  }

  const total = ESTADOS.length * ACCIONES.length * ROLES.length;

  it(`VIII ${total} combinaciones (7 estados × 5 acciones × 2 roles): la función SQL permite y rechaza exactamente lo que dice transiciones.ts`, async () => {
    const divergencias: string[] = [];
    let permitidas = 0;
    let rechazadas = 0;
    for (const estado of ESTADOS) {
      for (const accion of ACCIONES) {
        for (const rol of ROLES) {
          const c = await celda(estado);
          const actor = rol === 'CLIENTE' ? c.cliente : c.comerciante;
          const esperado = resolverTransicion(estado, accion, rol);
          const stockAntes = await stockDe(sql, c.producto);
          const r = await cambiarEstadoSql(
            sql,
            c.subId,
            actor,
            rol,
            accion,
            accion === 'RECHAZAR' ? 'Sin existencias hoy' : null,
          );
          const etiqueta = `${estado} + ${accion} + ${rol}`;
          const [fila] = await sql<{ status: string }[]>`
            select status from sub_orders where id = ${c.subId}`;
          const stockDespues = await stockDe(sql, c.producto);

          if (esperado === null) {
            rechazadas++;
            if (!esError(r)) divergencias.push(`${etiqueta}: SQL permitió (→ ${r.estado})`);
            else {
              if (r.codigo !== 'TRANSICION_INVALIDA')
                divergencias.push(`${etiqueta}: código ${r.codigo}`);
              if (r.detalle.estadoActual !== estado || r.detalle.accion !== accion)
                divergencias.push(`${etiqueta}: detalle ${JSON.stringify(r.detalle)}`);
            }
            if (fila!.status !== estado) divergencias.push(`${etiqueta}: el estado cambió`);
            if (stockDespues !== stockAntes) divergencias.push(`${etiqueta}: el stock cambió`);
          } else {
            permitidas++;
            if (esError(r)) divergencias.push(`${etiqueta}: SQL rechazó con ${r.codigo}`);
            else if (r.estado !== esperado)
              divergencias.push(`${etiqueta}: SQL → ${r.estado}, dominio → ${esperado}`);
            if (fila!.status !== esperado) divergencias.push(`${etiqueta}: estado final distinto`);
            // El stock vuelve una vez (4 unidades) solo al cancelar o rechazar.
            const devuelto = Number(stockDespues) - Number(stockAntes);
            if (devuelto !== (devuelveStock(esperado) ? 4 : 0))
              divergencias.push(`${etiqueta}: devolución de stock ${devuelto}`);
          }
        }
      }
    }
    // Cifras de la matriz (se imprimen en la evidencia del bloque B).
    console.info(
      `[T044] ${total} combinaciones: ${permitidas} permitidas, ${rechazadas} rechazadas, ${divergencias.length} divergencias`,
    );
    expect(permitidas).toBe(6); // 5 de la 005 + PENDIENTE→LISTO y ACEPTADO→RECHAZADO (spec 008) − ENTREGAR (spec 009)
    expect(divergencias).toEqual([]);
  });

  it('VIII ENTREGADO, CANCELADO y RECHAZADO son inmutables: ninguna acción de ningún rol los mueve', async () => {
    for (const estado of ESTADOS_FINALES) {
      for (const accion of ACCIONES) {
        for (const rol of ROLES) {
          const c = await celda(estado);
          const r = await cambiarEstadoSql(
            sql,
            c.subId,
            rol === 'CLIENTE' ? c.cliente : c.comerciante,
            rol,
            accion,
            'Motivo cualquiera',
          );
          expect(esError(r) && r.codigo, `${estado} + ${accion} + ${rol}`).toBe(
            'TRANSICION_INVALIDA',
          );
        }
      }
    }
  });

  it('VIII un rol que no es CLIENTE ni COMERCIANTE (ADMIN) no puede cambiar ningún estado: NO_ENCONTRADO', async () => {
    const c = await celda('PENDIENTE');
    const admin = await insertarUsuario(sql, 'ADMIN');
    for (const accion of ACCIONES) {
      const r = await cambiarEstadoSql(sql, c.subId, admin, 'ADMIN', accion, 'Motivo válido');
      expect(esError(r) && r.codigo, accion).toBe('NO_ENCONTRADO');
    }
  });
});

describe('VIII transiciones por API: 409, devolución única, subpedidos independientes y estado derivado', () => {
  let t: AppPrueba;
  let e: EscenarioPedidos;

  beforeAll(async () => {
    t = await crearAppPrueba();
    await t.limpiar();
    e = await escenarioPedidos(t);
  });
  afterAll(async () => {
    await t.cerrar();
  });

  const comerciante = (subId: string, ruta: string, c = e.a, cuerpo?: object) => {
    const r = request(t.http).post(`${API}/me/sub-orders/${subId}/${ruta}`).set(c.auth);
    return cuerpo ? r.send(cuerpo) : r;
  };
  const cancelar = (pedidoId: string, subId: string) =>
    request(t.http)
      .post(`${API}/me/orders/${pedidoId}/sub-orders/${subId}/cancel`)
      .set(e.cliente.auth);
  const estadoDePedido = async (pedidoId: string): Promise<string> =>
    (await request(t.http).get(`${API}/me/orders/${pedidoId}`).set(e.cliente.auth).expect(200)).body
      .status;

  it('FR-016 una transición inválida responde 409 TRANSICION_INVALIDA con details { estadoActual, accion }', async () => {
    const p = await pedidoDeDos(t, e);
    const sa = subpedidoDe(p, e.puestoA.id).id;
    await comerciante(sa, 'accept').expect(200);
    const r = await comerciante(sa, 'accept').expect(409);
    expect(r.body).toMatchObject({
      statusCode: 409,
      code: 'TRANSICION_INVALIDA',
      details: { estadoActual: 'ACEPTADO', accion: 'ACEPTAR' },
    });
  });

  it('FR-007 spec 009: el comerciante ya no puede entregar (la acción no existe) y el subpedido sigue como estaba', async () => {
    const p = await pedidoDeDos(t, e);
    const sa = subpedidoDe(p, e.puestoA.id).id;
    await comerciante(sa, 'ready').expect(200);
    await comerciante(sa, 'deliver').expect(404);
    const [fila] = await t.sql<
      { status: string }[]
    >`select status from sub_orders where id = ${sa}`;
    expect(fila!.status).toBe('LISTO');
  });

  it('FR-017 el stock se devuelve una sola vez: repetir cancelar o rechazar → 409 y el stock no vuelve a subir', async () => {
    const platano0 = Number(await stockEnBd(t, e.platano.id));
    const palta0 = Number(await stockEnBd(t, e.palta.id));
    const p = await pedidoDeDos(t, e); // 0,5 kg de plátano (A) y 2 palta (B)
    const sa = subpedidoDe(p, e.puestoA.id).id;
    const sb = subpedidoDe(p, e.puestoB.id).id;

    await cancelar(p.id, sa).expect(200);
    await cancelar(p.id, sa).expect(409);
    await comerciante(sa, 'reject', e.a, { reason: 'Ya estaba cancelado' }).expect(409);
    expect(Number(await stockEnBd(t, e.platano.id))).toBeCloseTo(platano0, 3);

    await comerciante(sb, 'reject', e.b, { reason: 'Sin existencias hoy' }).expect(200);
    await comerciante(sb, 'reject', e.b, { reason: 'Sin existencias hoy' }).expect(409);
    await cancelar(p.id, sb).expect(409);
    expect(Number(await stockEnBd(t, e.palta.id))).toBe(palta0);
    expect(Number(await stockEnBd(t, e.platano.id))).toBeCloseTo(platano0, 3);
  });

  it('FR-017 cancelar o rechazar un subpedido no toca el stock del otro subpedido del mismo pedido', async () => {
    const platano0 = Number(await stockEnBd(t, e.platano.id));
    const palta0 = Number(await stockEnBd(t, e.palta.id));
    const p = await pedidoDeDos(t, e);
    expect(Number(await stockEnBd(t, e.platano.id))).toBeCloseTo(platano0 - 0.5, 3);
    expect(Number(await stockEnBd(t, e.palta.id))).toBe(palta0 - 2);

    await cancelar(p.id, subpedidoDe(p, e.puestoA.id).id).expect(200);
    expect(Number(await stockEnBd(t, e.platano.id))).toBeCloseTo(platano0, 3); // A volvió
    expect(Number(await stockEnBd(t, e.palta.id))).toBe(palta0 - 2); // B sigue descontado

    // B sigue operativo: aceptar y listo no devuelven nada.
    const sb = subpedidoDe(p, e.puestoB.id).id;
    await comerciante(sb, 'accept', e.b).expect(200);
    await comerciante(sb, 'ready', e.b).expect(200);
    expect(Number(await stockEnBd(t, e.palta.id))).toBe(palta0 - 2);
  });

  it('FR-018 el estado del pedido recorre PENDIENTE → EN_PROCESO → LISTO → EN_PROCESO (recogido) → ENTREGADO', async () => {
    const p = await pedidoDeDos(t, e);
    const sa = subpedidoDe(p, e.puestoA.id).id;
    const sb = subpedidoDe(p, e.puestoB.id).id;
    expect(await estadoDePedido(p.id)).toBe('PENDIENTE');
    await comerciante(sa, 'accept').expect(200);
    expect(await estadoDePedido(p.id)).toBe('EN_PROCESO');
    await comerciante(sa, 'ready').expect(200);
    expect(await estadoDePedido(p.id)).toBe('EN_PROCESO'); // B sigue PENDIENTE
    await comerciante(sb, 'accept', e.b).expect(200);
    await comerciante(sb, 'ready', e.b).expect(200);
    expect(await estadoDePedido(p.id)).toBe('LISTO');
    // Spec 009: el repartidor recoge en cada puesto y entrega con el PIN del cliente.
    await marcarPagado(t, p.id);
    const rep = await repartidor(t);
    await tomarApi(t, rep, p.id).expect(200);
    await recogerApi(t, rep, p.id, sa).expect(200);
    expect(await estadoDePedido(p.id)).toBe('EN_PROCESO'); // A recogido, B aún LISTO
    await recogerApi(t, rep, p.id, sb).expect(200);
    expect(await estadoDePedido(p.id)).toBe('EN_PROCESO'); // todo recogido, aún sin entregar
    await entregarApi(t, rep, p.id, await pinDe(t, p.id)).expect(200);
    expect(await estadoDePedido(p.id)).toBe('ENTREGADO');
  });

  it('FR-019 con todos los subpedidos cancelados o rechazados el pedido queda CANCELADO; con uno entregado y otro rechazado, ENTREGADO', async () => {
    const p1 = await pedidoDeDos(t, e);
    await cancelar(p1.id, subpedidoDe(p1, e.puestoA.id).id).expect(200);
    expect(await estadoDePedido(p1.id)).toBe('PENDIENTE'); // B sigue vigente
    await comerciante(subpedidoDe(p1, e.puestoB.id).id, 'reject', e.b, {
      reason: 'Sin existencias hoy',
    }).expect(200);
    expect(await estadoDePedido(p1.id)).toBe('CANCELADO');

    const p2 = await pedidoDeDos(t, e);
    const sa = subpedidoDe(p2, e.puestoA.id).id;
    await comerciante(sa, 'accept').expect(200);
    await comerciante(sa, 'ready').expect(200);
    await comerciante(subpedidoDe(p2, e.puestoB.id).id, 'reject', e.b, {
      reason: 'Sin existencias hoy',
    }).expect(200);
    await entregarComoRepartidor(t, p2.id);
    expect(await estadoDePedido(p2.id)).toBe('ENTREGADO');
  });

  it('FR-018 la derivación del dominio coincide con lo que responde la API (mismos casos)', () => {
    expect(derivarEstadoPedido(['PENDIENTE', 'PENDIENTE'])).toBe('PENDIENTE');
    expect(derivarEstadoPedido(['ACEPTADO', 'PENDIENTE'])).toBe('EN_PROCESO');
    expect(derivarEstadoPedido(['LISTO', 'ENTREGADO'])).toBe('LISTO');
    expect(derivarEstadoPedido(['ENTREGADO', 'RECHAZADO'])).toBe('ENTREGADO');
    expect(derivarEstadoPedido(['CANCELADO', 'RECHAZADO'])).toBe('CANCELADO');
  });
});
