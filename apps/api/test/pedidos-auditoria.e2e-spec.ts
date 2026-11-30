import type { AccionAuditoria } from '@mercado/shared';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { validarDetalles } from '../src/modules/audit/domain/detalles-por-accion.js';
import { entregarComoRepartidor } from './setup/entregas.js';
import { API } from './setup/mercado.js';
import {
  escenarioPedidos,
  pedidoDeDos,
  pedir,
  subpedidoDe,
  type EscenarioPedidos,
} from './setup/pedidos.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Auditoría de pedidos y stock (RB-12, FR-024): las filas las escriben las funciones SQL y deben cumplir
// exactamente la forma que valida TypeScript (research R11).

interface Fila {
  action: string;
  actor_id: string;
  actor_role: string;
  entity_type: string;
  entity_id: string;
  result: string;
  details: Record<string, unknown>;
  ip: string | null;
  request_id: string | null;
}

describe('auditoría de pedidos (RB-12)', () => {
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

  const accion = (subId: string, ruta: string, cuerpo?: object, c = e.a) => {
    const r = request(t.http).post(`${API}/me/sub-orders/${subId}/${ruta}`).set(c.auth);
    return cuerpo ? r.send(cuerpo) : r;
  };

  const filasDe = (pedidoId: string, subs: string[]) =>
    t.sql<Fila[]>`
      select action, actor_id, actor_role, entity_type, entity_id, result, details,
             host(ip) as ip, request_id
        from audit_log
       where entity_id = ${pedidoId} or details ->> 'pedidoId' = ${pedidoId}
          or entity_id in ${t.sql(subs)}
       order by id`;

  it('FR-024 el ciclo completo audita PEDIDO_CREADO, STOCK_DESCONTADO, SUBPEDIDO_ACEPTADO/LISTO/RECOGIDO/ENTREGADO, SUBPEDIDO_RECHAZADO, PEDIDO_CANCELADO, STOCK_DEVUELTO y las acciones del repartidor (spec 009)', async () => {
    const pedido = await pedidoDeDos(t, e);
    const sa = subpedidoDe(pedido, e.puestoA.id);
    const sb = subpedidoDe(pedido, e.puestoB.id);
    await accion(sa.id, 'accept').expect(200);
    await accion(sa.id, 'ready').expect(200);
    await accion(sb.id, 'reject', { reason: 'Sin producto fresco' }, e.b).expect(200);
    await entregarComoRepartidor(t, pedido.id);

    const otro = await pedidoDeDos(t, e);
    const sc = subpedidoDe(otro, e.puestoA.id);
    await request(t.http)
      .post(`${API}/me/orders/${otro.id}/sub-orders/${sc.id}/cancel`)
      .set(e.cliente.auth)
      .expect(200);

    const filas = [
      ...(await filasDe(pedido.id, [sa.id, sb.id])),
      ...(await filasDe(otro.id, [sc.id, subpedidoDe(otro, e.puestoB.id).id])),
    ];
    const cuenta = (accion: string) => filas.filter((f) => f.action === accion).length;
    expect(cuenta('PEDIDO_CREADO')).toBe(2);
    expect(cuenta('STOCK_DESCONTADO')).toBe(4); // un movimiento por producto y por pedido
    expect(cuenta('SUBPEDIDO_ACEPTADO')).toBe(1);
    expect(cuenta('SUBPEDIDO_LISTO')).toBe(1);
    expect(cuenta('SUBPEDIDO_RECOGIDO')).toBe(1);
    expect(cuenta('LIQUIDACION_REGISTRADA')).toBe(1);
    expect(cuenta('PEDIDO_TOMADO')).toBe(1);
    expect(cuenta('SUBPEDIDO_ENTREGADO')).toBe(1);
    expect(cuenta('PEDIDO_ENTREGADO')).toBe(1);
    expect(cuenta('SUBPEDIDO_RECHAZADO')).toBe(1);
    expect(cuenta('PEDIDO_CANCELADO')).toBe(1);
    expect(cuenta('STOCK_DEVUELTO')).toBe(2); // el rechazado y el cancelado, uno por producto

    const quien: Record<string, [string, string]> = {
      PEDIDO_CREADO: [e.cliente.usuario.id, 'CLIENTE'],
      STOCK_DESCONTADO: [e.cliente.usuario.id, 'CLIENTE'],
      PEDIDO_CANCELADO: [e.cliente.usuario.id, 'CLIENTE'],
    };
    for (const f of filas) {
      expect(f.result).toBe('OK');
      expect(() => validarDetalles(f.action as AccionAuditoria, f.details), f.action).not.toThrow();
      if (quien[f.action]) {
        expect([f.actor_id, f.actor_role], f.action).toEqual(quien[f.action]);
      } else if (f.action === 'SUBPEDIDO_RECOGIDO' || f.action === 'SUBPEDIDO_ENTREGADO') {
        expect(f.actor_role).toBe('REPARTIDOR');
      } else if (f.action.startsWith('SUBPEDIDO_')) {
        expect(f.actor_role).toBe('COMERCIANTE');
      }
      // IP y requestId de la petición llegan a las filas escritas por SQL.
      expect(f.request_id, f.action).toBeTruthy();
    }
    const entidades = Object.fromEntries(filas.map((f) => [f.action, f.entity_type]));
    expect(entidades).toMatchObject({
      PEDIDO_CREADO: 'PEDIDO',
      STOCK_DESCONTADO: 'PRODUCTO',
      SUBPEDIDO_ACEPTADO: 'SUBPEDIDO',
      PEDIDO_CANCELADO: 'SUBPEDIDO',
      STOCK_DEVUELTO: 'PRODUCTO',
    });
    const cancelado = filas.find((f) => f.action === 'PEDIDO_CANCELADO')!;
    expect(cancelado.details).toEqual({
      pedidoId: otro.id,
      puestoId: e.puestoA.id,
      pedidoCancelado: false,
    });
    const rechazado = filas.find((f) => f.action === 'SUBPEDIDO_RECHAZADO')!;
    expect(rechazado.details.motivo).toBe('Sin producto fresco');
  });

  it('Principio IX ningún detalle de auditoría contiene datos personales', async () => {
    const pedido = await pedidoDeDos(t, e);
    const filas = await filasDe(
      pedido.id,
      pedido.subOrders.map((s) => s.id),
    );
    expect(filas.length).toBeGreaterThan(0);
    const texto = JSON.stringify(filas.map((f) => f.details));
    expect(texto).not.toContain(e.cliente.usuario.email);
    expect(texto).not.toMatch(/987654321|@mail\.com|Persona de prueba/);
  });

  it('RB-12 una operación fallida (409) no deja filas de auditoría de pedido ni de stock', async () => {
    const [{ antes }] = await t.sql<{ antes: string }[]>`
      select count(*) as antes from audit_log
       where action in ('PEDIDO_CREADO', 'STOCK_DESCONTADO', 'STOCK_DEVUELTO')`;
    await pedir(t, e.cliente, [
      { productId: e.platano.id, quantity: '1' },
      { productId: e.palta.id, quantity: '100' },
    ]).expect(409);
    const [{ despues }] = await t.sql<{ despues: string }[]>`
      select count(*) as despues from audit_log
       where action in ('PEDIDO_CREADO', 'STOCK_DESCONTADO', 'STOCK_DEVUELTO')`;
    expect(despues).toBe(antes);
  });
});
