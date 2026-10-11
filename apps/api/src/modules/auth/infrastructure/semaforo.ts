/** Limita cuántas tareas asíncronas se ejecutan a la vez; el resto espera en orden de llegada. */
export class Semaforo {
  private activos = 0;
  private readonly espera: (() => void)[] = [];

  constructor(private readonly maximo: number) {}

  async ejecutar<T>(tarea: () => Promise<T>): Promise<T> {
    if (this.activos >= this.maximo) {
      await new Promise<void>((resolve) => this.espera.push(resolve));
    } else {
      this.activos++;
    }
    try {
      return await tarea();
    } finally {
      const siguiente = this.espera.shift();
      // El hueco pasa directamente al siguiente en la cola; si no hay nadie, se libera.
      if (siguiente) siguiente();
      else this.activos--;
    }
  }
}
