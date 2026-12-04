/**
 * `Content-Disposition` de /api/media. Los adjuntos de WhatsApp traen el tipo
 * que declaró quien los mandó: un .html o .svg abierto en una pestaña correría
 * sus scripts con la sesión del empleado. Por eso solo se muestran en el
 * navegador los tipos inofensivos; el resto se descarga.
 */
const INLINE_TYPES = /^(image\/(jpeg|png|webp|gif|avif|heic|heif)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)$/i;

export function mediaContentDisposition(contentType: string, download: boolean, name: string | null): string | null {
  const mime = contentType.split(";")[0].trim();
  if (!download && INLINE_TYPES.test(mime)) return null;
  // Sin caracteres de control ni separadores de ruta; el nombre va codificado (RFC 5987).
  const clean = (name ?? "").replace(/[\u0000-\u001f\u007f/\\]/g, "_").trim().slice(0, 150);
  if (!clean) return "attachment";
  const encoded = encodeURIComponent(clean).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename*=UTF-8''${encoded}`;
}
