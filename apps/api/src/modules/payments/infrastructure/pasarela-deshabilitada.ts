import { ErrorDominio } from '../../../common/domain/error-dominio.js';
import type { PasarelaPagos } from '../application/ports/pasarela-pagos.js';

/** `MP_MODO=deshabilitado`: no hay cobro; cualquier intento de usar la pasarela responde 502. */
export class PasarelaDeshabilitada implements PasarelaPagos {
  private fallar(): never {
    throw new ErrorDominio(
      'PAGO_PROVEEDOR_NO_DISPONIBLE',
      'El pago con Mercado Pago no está habilitado en este entorno.',
    );
  }

  crearPreferencia(): never {
    return this.fallar();
  }

  obtenerPago(): never {
    return this.fallar();
  }

  buscarPagosPorReferencia(): never {
    return this.fallar();
  }

  reembolsar(): never {
    return this.fallar();
  }
}
