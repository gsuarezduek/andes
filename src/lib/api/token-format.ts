import { createHash, randomBytes } from "node:crypto";

/**
 * Formato de los tokens de la API de solo lectura (v165). Sin Prisma ni
 * `server-only`, para poder testearlo. Ver `ApiToken` en el schema.
 */

export const API_TOKEN_PREFIX = "andes_";

/** Cuántos caracteres del token se guardan en claro para reconocerlo en la lista. */
const VISIBLE_PREFIX_LENGTH = API_TOKEN_PREFIX.length + 6;

/** Token nuevo: `andes_` + 32 bytes aleatorios en base64url (43 caracteres). */
export function generateApiToken(): { token: string; hash: string; prefix: string } {
  const token = `${API_TOKEN_PREFIX}${randomBytes(32).toString("base64url")}`;
  return { token, hash: hashApiToken(token), prefix: token.slice(0, VISIBLE_PREFIX_LENGTH) };
}

/** Solo se guarda el SHA-256 (hex). Un token aleatorio de 256 bits no necesita sal. */
export function hashApiToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Token de un header `Authorization: Bearer …`; null si falta o no tiene el formato de Andes. */
export function parseBearerToken(header: string | null | undefined): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(header ?? "");
  if (!match) return null;
  const token = match[1];
  return token.startsWith(API_TOKEN_PREFIX) && token.length > API_TOKEN_PREFIX.length + 20 ? token : null;
}
