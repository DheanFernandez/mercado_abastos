import { randomUUID } from 'node:crypto';
import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import type {
  DatosPreferencia,
  PagoProveedor,
  PasarelaPagos,
  PreferenciaCreada,
  SolicitudReembolso,
} from '../application/ports/pasarela-pagos.js';

type Operacion = 'crearPreferencia' | 'obtenerPago' | 'buscarPagosPorReferencia' | 'reembolsar';

/**
 * Doble de la pasarela para las pruebas de integración (sin red). El test programa los pagos que el
 * "proveedor" informa y puede hacer fallar o retrasar cualquier operación.
 */
export class PasarelaMemoria implements PasarelaPagos {
  readonly preferencias: { id: string; datos: DatosPreferencia }[] = [];
  readonly pagos = new Map<string, PagoProveedor>();
  /** Reembolsos efectivos por clave de idempotencia (la misma clave no duplica). */
  readonly reembolsos = new Map<string, SolicitudReembolso & { mpRefundId: string }>();
  /** Todas las llamadas a `reembolsar`, también las repetidas. */
  readonly llamadasReembolso: SolicitudReembolso[] = [];
  private readonly fallos = new Map<Operacion, number>();
  private latenciaMs = 0;

  /** Programa un pago que el proveedor informará (por `obtenerPago` y por la búsqueda por referencia). */
  registrarPago(
    pago: Partial<PagoProveedor> & { id: string; referenciaExterna: string },
  ): PagoProveedor {
    const completo: PagoProveedor = {
      status: 'approved',
      statusDetail: 'accredited',
      montoCents: 0,
      moneda: 'PEN',
      aprobadoEn: new Date(),
      ...pago,
    };
    this.pagos.set(completo.id, completo);
    return completo;
  }

  /** Hace fallar las próximas `veces` llamadas a una operación (`Infinity` = siempre). */
  fallar(operacion: Operacion, veces = Infinity): void {
    this.fallos.set(operacion, veces);
  }

  dejarDeFallar(operacion?: Operacion): void {
    if (operacion) this.fallos.delete(operacion);
    else this.fallos.clear();
  }

  conLatencia(ms: number): void {
    this.latenciaMs = ms;
  }

  reiniciar(): void {
    this.preferencias.length = 0;
    this.pagos.clear();
    this.reembolsos.clear();
    this.llamadasReembolso.length = 0;
    this.fallos.clear();
    this.latenciaMs = 0;
  }

  private async entrar(operacion: Operacion): Promise<void> {
    if (this.latenciaMs > 0) await new Promise((r) => setTimeout(r, this.latenciaMs));
    const restantes = this.fallos.get(operacion);
    if (restantes !== undefined && restantes > 0) {
      this.fallos.set(operacion, restantes - 1);
      throw new ErrorDominio(
        'PAGO_PROVEEDOR_NO_DISPONIBLE',
        'El servicio de pagos no está disponible. Inténtalo de nuevo en unos minutos.',
      );
    }
  }

  async crearPreferencia(datos: DatosPreferencia): Promise<PreferenciaCreada> {
    await this.entrar('crearPreferencia');
    const id = `pref-${randomUUID()}`;
    this.preferencias.push({ id, datos });
    return {
      id,
      initPoint: `https://www.mercadopago.com.pe/checkout/v1/redirect?pref_id=${id}`,
      sandboxInitPoint: `https://sandbox.mercadopago.com.pe/checkout/v1/redirect?pref_id=${id}`,
    };
  }

  async obtenerPago(mpPaymentId: string): Promise<PagoProveedor> {
    await this.entrar('obtenerPago');
    const pago = this.pagos.get(mpPaymentId);
    if (!pago) {
      throw new ErrorDominio('PAGO_PROVEEDOR_NO_DISPONIBLE', 'El pago no existe en el proveedor.');
    }
    return pago;
  }

  async buscarPagosPorReferencia(pedidoId: string): Promise<PagoProveedor[]> {
    await this.entrar('buscarPagosPorReferencia');
    return [...this.pagos.values()].filter((p) => p.referenciaExterna === pedidoId);
  }

  async reembolsar(solicitud: SolicitudReembolso): Promise<{ mpRefundId: string }> {
    this.llamadasReembolso.push(solicitud);
    await this.entrar('reembolsar');
    const previo = this.reembolsos.get(solicitud.claveIdempotencia);
    if (previo) return { mpRefundId: previo.mpRefundId };
    const mpRefundId = `ref-${randomUUID()}`;
    this.reembolsos.set(solicitud.claveIdempotencia, { ...solicitud, mpRefundId });
    return { mpRefundId };
  }
}
