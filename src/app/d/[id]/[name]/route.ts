import { NextResponse, type NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { storage } from "@/lib/storage";
import { mediaContentDisposition } from "@/lib/media-disposition";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Archivo de WhatsApp público por un tiempo (v237): el comprobante de la
 * reserva que se le manda al cliente. Sin sesión (excluido en src/proxy.ts):
 * Meta lo baja de acá para entregarlo como documento, y el cliente tiene el
 * mismo link en el texto por si el adjunto no le llega. Se valida por el id
 * no adivinable (uuid) + `publicUntil`. El último tramo de la URL es solo el
 * nombre que ve el cliente: no se usa para buscar el archivo.
 * Cualquier fallo responde 404, sin decir si el archivo existe.
 */
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string; name: string }> }) {
  const { id } = await params;
  const notFound = () => NextResponse.json({ error: "no encontrado" }, { status: 404 });
  if (!/^[0-9a-f-]{36}$/i.test(id)) return notFound();

  const media = await prisma.whatsAppMedia.findUnique({
    where: { id },
    select: { storageKey: true, mimeType: true, fileName: true, publicUntil: true, deletedAt: true },
  });
  if (!media || media.deletedAt || !media.publicUntil || media.publicUntil <= new Date()) return notFound();

  let body: Buffer;
  try {
    ({ body } = await storage().get(media.storageKey));
  } catch (e) {
    console.error(`[whatsapp] /d: no se pudo leer ${media.storageKey}`, e);
    return notFound();
  }

  const disposition = mediaContentDisposition(media.mimeType, false, media.fileName);
  return new NextResponse(new Uint8Array(body), {
    headers: {
      "Content-Type": media.mimeType,
      ...(disposition ? { "Content-Disposition": disposition } : {}),
      "Content-Length": String(body.length),
      "Cache-Control": "private, max-age=300",
      "X-Content-Type-Options": "nosniff",
      "X-Robots-Tag": "noindex",
    },
  });
}
