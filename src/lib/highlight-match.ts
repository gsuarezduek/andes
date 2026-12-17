import { findMatches } from "@/lib/whatsapp/chat-search";

export type HighlightPart = { text: string; match: boolean };

/**
 * Separa `text` en fragmentos marcando dónde aparece `query`, sin mayúsculas
 * ni tildes (v250: «cuanto» marca «Cuánto»). Usa `findMatches` del buscador
 * del chat, que pliega sin cambiar el largo: los índices sirven para cortar
 * el texto original.
 */
export function splitByMatch(text: string, query: string): HighlightPart[] {
  const ranges = findMatches(text, query);
  if (ranges.length === 0) return [{ text, match: false }];
  const parts: HighlightPart[] = [];
  let cursor = 0;
  for (const [from, to] of ranges) {
    if (from > cursor) parts.push({ text: text.slice(cursor, from), match: false });
    parts.push({ text: text.slice(from, to), match: true });
    cursor = to;
  }
  if (cursor < text.length) parts.push({ text: text.slice(cursor), match: false });
  return parts;
}
