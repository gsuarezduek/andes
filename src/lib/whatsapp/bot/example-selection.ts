/**
 * Ejemplos del bot (v171): tope de carga y elección de los más parecidos al
 * mensaje del cliente. Puro y sin directiva: lo usan el editor (cliente), las
 * acciones y reply.ts.
 *
 * Por palabras clave, sin embeddings: la API de Anthropic no tiene embeddings
 * (harían falta otro proveedor y otra clave) y con 40 ejemplos cortos alcanza.
 */
export type BotExample = { question: string; answer: string };

export const MAX_BOT_EXAMPLES = 40;
/** Cuántos ejemplos van en cada respuesta del bot. */
export const RELEVANT_EXAMPLES = 6;

const STOPWORDS = new Set(
  (
    "que con por para una uno unos unas los las del al como mas pero sus les nos ella ellos este esta esto estos estas ese esa eso " +
    "hay hola buen buenas buenos dias tardes noches gracias muchas mucho quiero queria quisiera saber consulta consultar " +
    "tienen tenes tengo tiene puedo puede pueden podria seria favor cual cuales cuando donde desde hasta sobre entre tambien " +
    "solo muy ahi aca alla sin ser son era fue estoy esta estan algo alguna alguno todo toda todos todas otro otra cada " +
    "mismo misma vos usted ustedes yo mi mis tu tus su the and"
  ).split(" "),
);

function stem(word: string): string {
  const singular = word.length > 4 && word.endsWith("s") ? word.slice(0, -1) : word;
  return singular.slice(0, 6);
}

/** Palabras con contenido, sin tildes ni mayúsculas, reducidas a una raíz simple ("reservas" y "reservar" → "reserv"). */
export function keywords(text: string): Set<string> {
  const words = text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/);
  const out = new Set<string>();
  for (const w of words) {
    if (w.length < 3 || STOPWORDS.has(w)) continue;
    out.add(stem(w));
  }
  return out;
}

/**
 * Los `limit` ejemplos más parecidos a `query`, en el orden en que están
 * cargados. Cuenta las palabras en común (las de la pregunta del ejemplo
 * valen el doble que las de la respuesta) y pesa más las palabras raras entre
 * los ejemplos. Si hay empate, o ninguno se parece, gana el que está antes
 * en la lista: siempre van `limit` ejemplos, que también guían el tono.
 */
export function selectRelevantExamples<T extends BotExample>(examples: T[], query: string, limit = RELEVANT_EXAMPLES): T[] {
  if (examples.length <= limit) return examples;
  const docs = examples.map((e) => ({ q: keywords(e.question), a: keywords(e.answer) }));
  const df = new Map<string, number>();
  for (const d of docs) {
    for (const t of new Set([...d.q, ...d.a])) df.set(t, (df.get(t) ?? 0) + 1);
  }
  const idf = (t: string) => Math.log(1 + examples.length / (df.get(t) ?? 1));
  const terms = keywords(query);

  const scored = docs.map((d, index) => {
    let score = 0;
    for (const t of terms) {
      if (d.q.has(t)) score += idf(t);
      else if (d.a.has(t)) score += idf(t) / 2;
    }
    return { index, score };
  });
  scored.sort((x, y) => y.score - x.score || x.index - y.index);
  const chosen = new Set(scored.slice(0, limit).map((s) => s.index));
  return examples.filter((_, i) => chosen.has(i));
}

/** Lo que se compara contra los ejemplos: los dos últimos mensajes del cliente (el último solo puede ser "¿y para el finde?"). */
export function exampleQuery(transcript: { role: "user" | "assistant"; content: string }[]): string {
  return transcript
    .filter((t) => t.role === "user")
    .slice(-2)
    .map((t) => t.content)
    .join("\n");
}
