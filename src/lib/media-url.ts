/** Links a /api/media. Sin directiva a propósito: los usan pantallas del servidor y del celular. */

/** El archivo entero (para abrirlo o descargarlo). */
export function mediaUrl(key: string): string {
  return `/api/media?key=${encodeURIComponent(key)}`;
}

/** Miniatura de una foto (v305): todo cuadradito va con esta, nunca con la foto entera. */
export function thumbUrl(key: string): string {
  return `${mediaUrl(key)}&thumb=1`;
}

const HOUR = 3600;
const WEEK = 7 * 24 * HOUR;

/**
 * Cuántos segundos guarda el navegador un archivo. Una semana para las fotos y
 * videos de autos y los adjuntos de WhatsApp: su clave es única y nunca se
 * reescriben con otro contenido. Una hora para el resto: actas y firmas se
 * pueden volver a generar con la misma clave, y los documentos del cliente
 * (licencia, DNI) no conviene dejarlos días en el celular.
 */
export function mediaMaxAge(key: string): number {
  return /^(uploads\/[^/]+\/(photos|damages|videos)\/|whatsapp\/)/.test(key) ? WEEK : HOUR;
}
