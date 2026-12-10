import { NextResponse } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { parseBookingReceipts } from "@/lib/booking-receipts";
import { fetchReceiptFile } from "@/lib/booking-receipts-server";

export const runtime = "nodejs";

const EXT: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "application/pdf": "pdf" };

/**
 * Comprobante de pago que el cliente subió en la web (v177). El archivo vive
 * en WordPress: se pide a andes-sync en el momento y no se guarda en Andes.
 * Solo se sirve si el comprobante figura en esa reserva.
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; receiptId: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });

  const { id, receiptId } = await params;
  const rid = Number(receiptId);
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || !Number.isInteger(rid) || rid <= 0) {
    return NextResponse.json({ error: "parámetros inválidos" }, { status: 400 });
  }
  const rental = await prisma.rental.findUnique({ where: { id }, select: { bookingReceipts: true, wpBookingId: true } });
  if (!rental || !parseBookingReceipts(rental.bookingReceipts).some((r) => r.id === rid)) {
    return NextResponse.json({ error: "no encontrado" }, { status: 404 });
  }

  let file: Awaited<ReturnType<typeof fetchReceiptFile>>;
  try {
    file = await fetchReceiptFile(rid);
  } catch (e) {
    console.error(`[receipts] no se pudo traer el comprobante ${rid} de WordPress`, e);
    return NextResponse.json({ error: "no se pudo traer el comprobante de la web" }, { status: 502 });
  }
  if (!file) return NextResponse.json({ error: "la web no tiene ese comprobante" }, { status: 404 });

  return new NextResponse(new Uint8Array(file.body), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `inline; filename="comprobante-${rental.wpBookingId ?? id}-${rid}.${EXT[file.mime]}"`,
      "Cache-Control": "private, no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
