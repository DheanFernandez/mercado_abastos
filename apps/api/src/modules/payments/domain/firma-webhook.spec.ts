import { calcularFirma, construirManifiesto, validarFirma } from './firma-webhook.js';

const SECRETO = 'whsec-de-pruebas-0123456789';
const AHORA = 1_760_000_000_000;
const REQ = 'req-9f1c';
const DATA = '123456789';

function cabecera(ts: number, opciones: { secreto?: string; dataId?: string; req?: string } = {}) {
  const manifiesto = construirManifiesto(opciones.dataId ?? DATA, opciones.req ?? REQ, String(ts));
  return `ts=${ts},v1=${calcularFirma(opciones.secreto ?? SECRETO, manifiesto)}`;
}

const base = { xRequestId: REQ, dataId: DATA, secreto: SECRETO, ahoraMs: AHORA };

describe('validarFirma (webhook de Mercado Pago)', () => {
  it('FR-006 el manifiesto tiene la forma id:…;request-id:…;ts:…;', () => {
    expect(construirManifiesto('123', 'abc', '1700000000000')).toBe(
      'id:123;request-id:abc;ts:1700000000000;',
    );
  });

  it('FR-006 acepta una firma válida', () => {
    expect(validarFirma({ ...base, xSignature: cabecera(AHORA) })).toEqual({ valida: true });
  });

  it('FR-006 rechaza un ts alterado', () => {
    const alterada = cabecera(AHORA).replace(`ts=${AHORA}`, `ts=${AHORA + 1}`);
    expect(validarFirma({ ...base, xSignature: alterada })).toEqual({
      valida: false,
      motivo: 'FIRMA',
    });
  });

  it('FR-006 rechaza un secreto incorrecto', () => {
    expect(
      validarFirma({ ...base, xSignature: cabecera(AHORA, { secreto: 'otro-secreto' }) }),
    ).toEqual({ valida: false, motivo: 'FIRMA' });
  });

  it('FR-006 rechaza un request-id o un data.id alterados', () => {
    expect(validarFirma({ ...base, xSignature: cabecera(AHORA), xRequestId: 'otro' })).toEqual({
      valida: false,
      motivo: 'FIRMA',
    });
    expect(validarFirma({ ...base, xSignature: cabecera(AHORA), dataId: '999' })).toEqual({
      valida: false,
      motivo: 'FIRMA',
    });
  });

  it('FR-006 data.id se normaliza siempre a minúsculas', () => {
    const firma = cabecera(AHORA, { dataId: 'abc123' });
    expect(validarFirma({ ...base, dataId: 'ABC123', xSignature: firma })).toEqual({
      valida: true,
    });
  });

  it('FR-006 cabeceras ausentes o con forma inválida son inválidas', () => {
    for (const xSignature of [undefined, '', '   ', 'basura', `ts=${AHORA}`, 'v1=abc']) {
      expect(validarFirma({ ...base, xSignature })).toEqual({ valida: false, motivo: 'CABECERAS' });
    }
    expect(validarFirma({ ...base, xSignature: cabecera(AHORA), xRequestId: undefined })).toEqual({
      valida: false,
      motivo: 'CABECERAS',
    });
    expect(validarFirma({ ...base, xSignature: cabecera(AHORA), dataId: undefined })).toEqual({
      valida: false,
      motivo: 'CABECERAS',
    });
  });

  it('FR-006 un v1 de distinta longitud no lanza y es inválido', () => {
    expect(validarFirma({ ...base, xSignature: `ts=${AHORA},v1=abcd` })).toEqual({
      valida: false,
      motivo: 'FIRMA',
    });
  });

  it('FR-006 rechaza una firma válida con más de 10 minutos de antigüedad', () => {
    expect(validarFirma({ ...base, xSignature: cabecera(AHORA - 11 * 60_000) })).toEqual({
      valida: false,
      motivo: 'TS_ANTIGUO',
    });
    expect(validarFirma({ ...base, xSignature: cabecera(AHORA - 9 * 60_000) })).toEqual({
      valida: true,
    });
  });

  it('FR-006 acepta un ts en segundos', () => {
    const segundos = Math.floor(AHORA / 1000);
    expect(validarFirma({ ...base, xSignature: cabecera(segundos) })).toEqual({ valida: true });
  });
});
