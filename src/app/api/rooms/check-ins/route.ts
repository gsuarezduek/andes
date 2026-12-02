import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { storage, roomCheckInPdfKey } from "@/lib/storage";
import { renderRoomCheckInPdf } from "@/lib/rooms/check-in-server";

export const runtime = "nodejs";

/** PDF de la ficha de ingreso de una habitación. Si todavía no está guardado, lo genera al vuelo. */
export async function GET(req: NextRequest) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });

  const id = req.nextUrl.searchParams.get("id") ?? "";
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) return NextResponse.json({ error: "id inválido" }, { status: 400 });

  let pdf: Buffer;
  try {
    pdf = (await storage().get(roomCheckInPdfKey(id))).body;
  } catch {
    try {
      pdf = await renderRoomCheckInPdf(id);
      await storage().put(roomCheckInPdfKey(id), pdf, "application/pdf");
    } catch {
      return NextResponse.json({ error: "no encontrado" }, { status: 404 });
    }
  }
  return new NextResponse(new Uint8Array(pdf), {
    headers: { "Content-Type": "application/pdf", "Content-Disposition": `inline; filename="ficha-ingreso-${id}.pdf"` },
  });
}
