/**
 * Espera `promesa`, pero la rechaza si no responde en `ms`. No cancela el trabajo que quedó atrás
 * (por ejemplo, un comando a Redis), solo deja de esperarlo.
 */
export async function conTiempoLimite<T>(promesa: Promise<T>, ms: number): Promise<T> {
  let temporizador: NodeJS.Timeout | undefined;
  const limite = new Promise<never>((_, reject) => {
    temporizador = setTimeout(() => reject(new Error(`sin respuesta en ${ms} ms`)), ms);
  });
  try {
    return await Promise.race([promesa, limite]);
  } finally {
    clearTimeout(temporizador);
  }
}
