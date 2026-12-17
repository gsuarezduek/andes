/**
 * v250: reglas puras del buscador de la bandeja de WhatsApp. Las usa la
 * consulta del servidor (`inbox-search.ts`), el filtro instantáneo de la
 * lista y los tests: así la lista y la base coinciden en qué es «coincidir».
 */
import { foldForSearch } from "@/lib/whatsapp/chat-search";

/** Desde cuántas letras se busca en todos los chats (en el servidor), por nombre o teléfono. */
export const INBOX_SEARCH_MIN = 2;
/**
 * Desde cuántas letras se busca también en el texto de los mensajes: el
 * índice trigram necesita 3; con 2 la base recorre todos los mensajes.
 */
export const MESSAGE_SEARCH_MIN = 3;
/** Chats por tanda: «Ver más» trae la siguiente. */
export const INBOX_SEARCH_PAGE = 30;

/** Escapa los comodines de LIKE (`\`, `%`, `_`): se busca el texto tal cual. */
export function escapeLike(text: string): string {
  return text.replace(/[\\%_]/g, (c) => `\\${c}`);
}

export type PhoneQuery = {
  /** Los dígitos tipeados, sin ceros adelante («0261…» → «261…»). */
  digits: string;
  /** Con 10 dígitos o más: los últimos 7, para el formato local con «15». */
  suffix: string | null;
};

/**
 * Si lo tipeado parece un teléfono (solo dígitos, espacios, guiones,
 * paréntesis, puntos o «+»), lo que hay que comparar contra los dígitos del
 * número guardado (`+5492615551234`). «261 555-1234» y «+54 9 261…» buscan
 * por dígitos; «0261 15 555 1234» no aparece tal cual en el E.164, por eso
 * también cuenta que el número termine en los últimos 7.
 */
export function phoneQuery(query: string): PhoneQuery | null {
  const q = query.trim();
  if (!/^[\d\s()+\-./]+$/.test(q)) return null;
  const digits = q.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length < 3) return null;
  return { digits, suffix: digits.length >= 10 ? digits.slice(-7) : null };
}

/** El mismo criterio que la consulta del servidor. */
export function phoneMatches(phoneE164: string, query: PhoneQuery): boolean {
  const phone = phoneE164.replace(/\D/g, "");
  return phone.includes(query.digits) || (query.suffix != null && phone.endsWith(query.suffix));
}

/** Filtro instantáneo de la lista ya cargada: nombre (sin tildes) o teléfono. */
export function matchesNameOrPhone(name: string | null | undefined, phoneE164: string, query: string): boolean {
  const q = foldForSearch(query.trim());
  if (!q) return true;
  if (name && foldForSearch(name).includes(q)) return true;
  const phone = phoneQuery(query);
  return phone != null && phoneMatches(phoneE164, phone);
}
