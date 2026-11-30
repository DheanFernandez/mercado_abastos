import type { ClienteIa } from '../application/asistente.js';

const TIEMPO_LIMITE_MS = 25_000;

interface RespuestaGemini {
  candidates?: { content?: { parts?: { text?: string }[] } }[];
}

/** Cliente mínimo de la API REST de Gemini (sin SDK). La clave va en cabecera y nunca se registra. */
export class GeminiCliente implements ClienteIa {
  constructor(
    private readonly apiKey: string,
    private readonly modelo: string,
  ) {}

  async generarJson(instrucciones: string, peticion: string): Promise<string> {
    const respuesta = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(this.modelo)}:generateContent`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': this.apiKey },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: instrucciones }] },
          contents: [{ role: 'user', parts: [{ text: peticion }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.3 },
        }),
        signal: AbortSignal.timeout(TIEMPO_LIMITE_MS),
      },
    );
    if (!respuesta.ok) throw new Error(`Gemini respondió ${respuesta.status}`);
    const cuerpo = (await respuesta.json()) as RespuestaGemini;
    const texto = cuerpo.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('');
    if (!texto) throw new Error('Gemini no devolvió texto');
    return texto;
  }
}
