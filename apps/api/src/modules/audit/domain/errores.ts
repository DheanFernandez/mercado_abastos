/** Error de programación: una entrada incompleta o con secretos nunca debe llegar a la BD. */
export class EntradaAuditoriaInvalida extends Error {
  constructor(motivo: string) {
    super(`Entrada de auditoría inválida: ${motivo}`);
    this.name = 'EntradaAuditoriaInvalida';
  }
}
