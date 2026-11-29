# ADR-009: Pago único del pedido con Mercado Pago Checkout Pro (sin split)

- **Estado**: Aceptado (2026-11-29)
- **Spec**: [008-pago-mercadopago](../../../specs/008-pago-mercadopago/spec.md)
- **Constitución**: enmienda MINOR 1.1.0 (restricciones tecnológicas "Pagos V1" y principio VII)
- **Sustituye a**: la decisión inicial "Pagos V1: Yape/Plin directos al repartidor; sin pasarela bancaria"

> Nota: los ADR del proyecto viven en `docs/arquitectura/adr/` (carpeta existente); se mantiene allí.

## Contexto

El cliente compra en varios puestos con un solo carrito. La ficha maestra original preveía que el cliente pagara por
Yape/Plin al repartidor (RB-06 a RB-08). Para el piloto se quiere cobrar **una sola vez** el pedido completo (todos los
puestos y el envío), reembolsar automáticamente lo que un comerciante rechace y expirar los pedidos sin pagar. El
repartidor sigue comprando en cada puesto, pero pagando fuera del sistema (Yape/Plin o efectivo); el sistema solo
registra la liquidación (Spec 009). El cobro con dinero real queda fuera de V1: solo Sandbox.

## Decisión

- El cliente paga el pedido completo **a la cuenta de la plataforma** con **Mercado Pago Checkout Pro clásico**
  (API de Preferencias, una preferencia por pedido, redirección, notificaciones de tipo `payment`).
- Una sola cuenta receptora: el dinero llega a la plataforma; los comerciantes y el repartidor se liquidan por
  registro interno (`monto_liquidacion` por subpedido).
- Integración detrás del puerto `PasarelaPagos` con el SDK oficial `mercadopago`; credenciales solo en el servidor.
- El webhook se valida con firma HMAC-SHA256, no se confía en su cuerpo (se consulta el pago al proveedor) y es
  idempotente por `UNIQUE(mp_payment_id)` y `UNIQUE(x-request-id)`.
- El pago, la expiración y los reembolsos son funciones SQL con `FOR UPDATE`; los reembolsos usan una bandeja de
  salida con clave de idempotencia estable.

## Alternativas descartadas

| Alternativa                                                  | Por qué se descartó                                                                                                                                                    |
| ------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Split 1:1 con OAuth por comerciante** (marketplace)        | Exige que cada comerciante vincule su cuenta de Mercado Pago y un pago por puesto: contradice el pago único del carrito y complica los reembolsos parciales            |
| **Split 1:N** (un pago repartido entre varios vendedores)    | No accesible con la integración y las cuentas de este proyecto; añadiría dependencia de funciones del proveedor que no podemos validar en Sandbox                      |
| **Pago contra entrega** (efectivo o Yape/Plin al repartidor) | No hay cobro previo: pedidos sin pagar retienen stock y se pierden ventas; no permite reembolsos automáticos ni expiración con garantía; riesgo de caja del repartidor |
| Bricks / Checkout API                                        | Exigen formularios propios y manejo del token de tarjeta en nuestra web (alcance PCI mayor)                                                                            |
| "Checkout Pro con Orders"                                    | Otro modelo de API y de notificaciones; no aporta nada al piloto                                                                                                       |

## Consecuencias

- **Constitución**: la fila "Pagos V1" y el principio VII se enmiendan (1.1.0). La idempotencia del webhook es por
  identificadores del proveedor, no por `Idempotency-Key`.
- **Ficha maestra**: RB-06 a RB-08 y la sección 7 de estados describían el flujo Yape/Plin; se actualizan (tarea T083).
  Los estados de pago nuevos (`payment_status`) conviven con los del pedido.
- **Dinero de terceros en la plataforma**: la plataforma custodia el dinero hasta liquidar; en V1 es Sandbox. Antes de
  dinero real habrá que revisar obligaciones legales, facturación (SUNAT) y contracargos (fuera de alcance).
- **Dependencia externa** (principio X): el fallo de Mercado Pago no bloquea crear pedidos; `MP_MODO=deshabilitado`
  mantiene el flujo anterior sin cobro y en producción exige `MP_MODO=sandbox` (falla al arrancar si no).
- **Spec 009**: el repartidor ya no cobra al cliente; su pago a los puestos y la liquidación se registran en el sistema.
- **Operación**: hay que registrar la URL del webhook y la clave secreta en el panel de Mercado Pago, y programar la
  expiración (`pg_cron` en Supabase) con respaldo perezoso.
