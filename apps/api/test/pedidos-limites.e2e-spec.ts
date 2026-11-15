import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { desdeIp, ipAleatoria } from './setup/ip.js';
import { sesionDe, type SesionDePrueba } from './setup/fixtures.js';
import { API } from './setup/mercado.js';
import { crearAppPrueba, type AppPrueba } from './setup/test-app.js';

// Principio IX: crear pedido se limita por usuario autenticado (clave userId) y, además, con un tope alto
// por IP como protección. Los valores se reducen por entorno para no lanzar cientos de peticiones.

describe('límites de peticiones al crear pedido (IX)', () => {
  let t: AppPrueba;
  let clienteA: SesionDePrueba;
  let clienteB: SesionDePrueba;
  let clienteC: SesionDePrueba;
  const anterior = {
    usuario: process.env.ORDERS_RL_CREAR,
    ip: process.env.ORDERS_RL_CREAR_IP,
  };

  beforeAll(async () => {
    process.env.ORDERS_RL_CREAR = '3/900';
    process.env.ORDERS_RL_CREAR_IP = '5/900';
    t = await crearAppPrueba();
    await t.limpiar();
    clienteA = await sesionDe(t, 'CLIENTE');
    clienteB = await sesionDe(t, 'CLIENTE');
    clienteC = await sesionDe(t, 'CLIENTE');
  });
  afterAll(async () => {
    await t.cerrar();
    for (const [clave, valor] of [
      ['ORDERS_RL_CREAR', anterior.usuario],
      ['ORDERS_RL_CREAR_IP', anterior.ip],
    ] as const) {
      if (valor === undefined) delete process.env[clave];
      else process.env[clave] = valor;
    }
  });

  // Cuerpo vacío: responde 400, pero el límite se cuenta antes de validar.
  const crear = (s: SesionDePrueba, ip: string) =>
    request(t.http).post(`${API}/orders`).set(s.auth).set(desdeIp(ip)).send({});

  it('IX el límite se cuenta por usuario: el cuarto intento del mismo cliente → 429 aunque cambie de IP, y otro cliente no se ve afectado', async () => {
    for (let i = 0; i < 3; i++) await crear(clienteA, ipAleatoria()).expect(400);
    const bloqueado = await crear(clienteA, ipAleatoria()).expect(429);
    expect(bloqueado.body).toMatchObject({ statusCode: 429, code: 'DEMASIADAS_PETICIONES' });
    expect(bloqueado.headers['retry-after']).toBeDefined();
    await crear(clienteB, ipAleatoria()).expect(400);
  });

  it('IX el tope por IP protege aunque cada usuario esté por debajo de su límite: la sexta petición desde la misma IP → 429', async () => {
    const ip = ipAleatoria();
    // Cinco peticiones de usuarios distintos desde la misma IP (B ya hizo 1 con otra IP; C y D usan esta).
    const otros = [clienteB, clienteC, await sesionDe(t, 'CLIENTE'), await sesionDe(t, 'CLIENTE')];
    for (const s of otros) await crear(s, ip).expect(400);
    await crear(await sesionDe(t, 'CLIENTE'), ip).expect(400);
    const bloqueado = await crear(await sesionDe(t, 'CLIENTE'), ip).expect(429);
    expect(bloqueado.body.code).toBe('DEMASIADAS_PETICIONES');
  });
});
