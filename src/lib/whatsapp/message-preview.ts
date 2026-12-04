export type PreviewMessage = {
  body: string | null;
  viaTemplate?: boolean;
  templateName?: string | null;
  media: { kind: string; mimeType: string; fileName?: string | null } | null;
};

/** "📄 PDF", "🎤 Audio"… según el tipo real del adjunto. */
export function mediaLabel(media: { kind: string; mimeType: string }): string {
  switch (media.kind) {
    case "image":
      return "📷 Foto";
    case "sticker":
      return "🏷️ Sticker";
    case "audio":
      return "🎤 Audio";
    case "video":
      return "🎬 Video";
  }
  const mime = media.mimeType.split(";")[0].trim();
  if (mime === "application/pdf") return "📄 PDF";
  if (/wordprocessingml|msword/.test(mime)) return "📝 Word";
  if (/spreadsheetml|ms-excel|csv/.test(mime)) return "📊 Planilla";
  return "📎 Documento";
}

/** Una línea para el listado: tipo de adjunto + nombre del archivo o texto. */
export function messagePreview(message: PreviewMessage | null): string {
  if (!message) return "Sin mensajes todavía";
  if (message.media) {
    const detail = message.body || message.media.fileName;
    return detail ? `${mediaLabel(message.media)} · ${detail}` : mediaLabel(message.media);
  }
  if (message.body) return message.body;
  if (message.viaTemplate) return `Plantilla: ${message.templateName ?? ""}`.trim();
  return "📎 Adjunto no disponible";
}
