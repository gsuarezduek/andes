import type { WhatsAppSource } from "@prisma/client";

/** `referral` del webhook de Meta: solo viene cuando el cliente llegó desde un anuncio "Enviar mensaje". */
export type InboundReferral = { sourceUrl?: string; headline?: string };

const fromUrl = (url: string): WhatsAppSource | null => {
  if (/instagram|ig\.me/i.test(url)) return "instagram";
  if (/facebook|fb\.(me|com|watch)/i.test(url)) return "facebook";
  if (/google|gclid/i.test(url)) return "google";
  return null;
};

/** Canal del primer contacto: el anuncio, o lo que diga el texto precargado del botón de la web. */
export function detectSource(text: string | undefined, referral: InboundReferral | undefined): WhatsAppSource | null {
  if (referral?.sourceUrl) {
    const source = fromUrl(referral.sourceUrl);
    if (source) return source;
  }
  if (!text) return null;
  if (/\binstagram\b/i.test(text)) return "instagram";
  if (/\bfacebook\b/i.test(text)) return "facebook";
  if (/\bgoogle\b(?!\s*(maps|pay))/i.test(text)) return "google";
  if (/(p[aá]gina|sitio) web|mdzrentacar\.com|\bsu web\b/i.test(text)) return "website";
  return null;
}
