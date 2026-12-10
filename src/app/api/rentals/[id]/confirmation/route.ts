import { NextResponse, type NextRequest } from "next/server";
import { getSessionUser } from "@/lib/auth-helpers";
import { renderBookingConfirmation } from "@/lib/booking-confirmation/server";
import { isConfirmationLocale } from "@/lib/booking-confirmation/dictionary";

export const runtime = "nodejs";

/**
 * Confirmación de reserva en PDF (para mandarle al cliente por WhatsApp).
 * `?lang=es|pt|en`. Se arma a demanda y solo lee la reserva.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return NextResponse.json({ error: "no autorizado" }, { status: 401 });

  const { id } = await params;
  if (!/^[a-zA-Z0-9_-]+$/.test(id)) {
    return NextResponse.json({ error: "id inválido" }, { status: 400 });
  }
  const lang = req.nextUrl.searchParams.get("lang") ?? "es";
  if (!isConfirmationLocale(lang)) {
    return NextResponse.json({ error: "idioma inválido" }, { status: 400 });
  }

  let result: Awaited<ReturnType<typeof renderBookingConfirmation>>;
  try {
    result = await renderBookingConfirmation(id, lang);
  } catch (e) {
    console.error(`[booking-confirmation] no se pudo generar el PDF de la reserva ${id}`, e);
    return NextResponse.json({ error: "no se pudo generar el PDF" }, { status: 500 });
  }
  if (!result) return NextResponse.json({ error: "no encontrado" }, { status: 404 });

  return new NextResponse(new Uint8Array(result.pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${result.fileName}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
