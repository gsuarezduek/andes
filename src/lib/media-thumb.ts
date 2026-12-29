import "server-only";
import sharp from "sharp";

/** Lado mayor: alcanza para un cuadradito de 3 por fila en un celular de pantalla densa. */
export const THUMB_MAX_DIM = 480;
const THUMB_QUALITY = 70;

const PHOTO_TYPES = /^image\/(jpeg|png|webp)\b/;

/**
 * Miniatura WebP de una foto (v305). Se arma en el momento y no se guarda: el
 * navegador ya la conserva (`mediaMaxAge`). `null` si no es una foto o no se
 * pudo leer: quien llama sirve el original.
 */
export async function makeThumb(body: Buffer, contentType: string): Promise<Buffer | null> {
  if (!PHOTO_TYPES.test(contentType)) return null;
  try {
    return await sharp(body, { failOn: "none" })
      .rotate() // aplica la orientación EXIF antes de quitarla
      .resize({ width: THUMB_MAX_DIM, height: THUMB_MAX_DIM, fit: "inside", withoutEnlargement: true })
      .webp({ quality: THUMB_QUALITY })
      .toBuffer();
  } catch {
    return null;
  }
}
