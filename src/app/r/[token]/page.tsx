import type { Metadata } from "next";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { formatDateTime } from "@/lib/datetime";
import { getDictionary, type Locale } from "@/lib/i18n";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { bookingLinkStatus, isLinkPreviewAgent, webSearchUrl } from "@/lib/booking-links/web";

export const metadata: Metadata = { title: "MDZ Rent a Car", robots: { index: false, follow: false } };

/**
 * Link de reserva del bot (v172), público y sin sesión. Vigente: redirige a
 * la web con todo precargado. Vencido o ya usado: lo dice claro, sin pasar
 * por el pago, y ofrece volver a cotizar. Se valida por el código no
 * adivinable + el vencimiento (mismo criterio que la firma remota).
 */
export default async function BookingLinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const quote = await prisma.rentalQuote.findUnique({
    where: { bookingToken: token },
    select: {
      id: true,
      bookingToken: true,
      bookingUrl: true,
      bookingLang: true,
      holdUntil: true,
      bookedRentalId: true,
      linkOpenedAt: true,
      startAt: true,
      endAt: true,
      pickupPlaceId: true,
      pickupPlaceName: true,
      returnPlaceId: true,
      returnPlaceName: true,
      vehicle: { select: { brand: true, model: true } },
    },
  });
  const locale: Locale = quote?.bookingLang === "en" ? "en" : "es";
  const t = getDictionary(locale).bookingLink;

  if (!quote) {
    return <Notice title={t.invalidTitle} body={t.invalidBody} />;
  }

  // Server component: se evalúa una vez por request, leer el reloj acá es correcto.
  const now = new Date();
  const status = bookingLinkStatus(quote, now);
  if (status === "active" && quote.bookingUrl) {
    // La vista previa que arma WhatsApp al mandar el link no cuenta como apertura.
    if (!quote.linkOpenedAt && !isLinkPreviewAgent((await headers()).get("user-agent"))) {
      await prisma.rentalQuote.update({ where: { id: quote.id }, data: { linkOpenedAt: now } });
    }
    redirect(quote.bookingUrl);
  }

  const summary = (
    <p className="text-sm text-foreground/70">
      <span className="font-medium text-foreground">{vehicleBrandModel(quote.vehicle)}</span>
      <br />
      {formatDateTime(quote.startAt)} → {formatDateTime(quote.endAt)}
      {quote.pickupPlaceName ? (
        <>
          <br />
          {quote.pickupPlaceName}
          {quote.returnPlaceName && quote.returnPlaceName !== quote.pickupPlaceName ? ` → ${quote.returnPlaceName}` : ""}
        </>
      ) : null}
    </p>
  );

  if (status === "booked") {
    return <Notice title={t.bookedTitle} body={t.bookedBody} extra={summary} />;
  }

  const requoteUrl = webSearchUrl(
    { startAt: quote.startAt, endAt: quote.endAt, pickupPlaceId: quote.pickupPlaceId, returnPlaceId: quote.returnPlaceId },
    now,
  );
  return (
    <Notice
      title={t.expiredTitle}
      body={t.expiredBody}
      extra={
        <>
          {summary}
          <a
            href={requoteUrl}
            className="block rounded-xl bg-foreground px-4 py-3 text-center text-base font-medium text-background"
          >
            {t.requoteWeb}
          </a>
          <p className="text-xs text-foreground/50">{t.backToChat}</p>
        </>
      }
    />
  );
}

function Notice({ title, body, extra }: { title: string; body: string; extra?: React.ReactNode }) {
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <p className="text-sm font-semibold tracking-wide text-foreground/50">MDZ Rent a Car</p>
      <h1 className="text-2xl font-bold tracking-tight">{title}</h1>
      <p className="text-base text-foreground/70">{body}</p>
      {extra}
    </main>
  );
}
