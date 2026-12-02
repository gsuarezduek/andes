import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth-helpers";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { getBookingDetail, bookingGuestLabel } from "@/lib/rooms/queries";
import { nightsBetween } from "@/lib/rooms/dates";
import { roomPaidTotal } from "@/lib/rooms/payments";
import { roomInventoryItems } from "@/lib/rooms/check-in";
import { getCurrentRoomContract } from "@/lib/rooms/check-in-server";
import { getCurrentUsdRate, getUsdRateHistory } from "@/lib/usd-rate-queries";
import { CheckInWizard } from "@/components/rooms/check-in-wizard";

export const metadata: Metadata = { title: "Ingreso del huésped — Andes" };

const fmt = (k: string) => `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)}`;

export default async function RoomCheckInPage({ params }: { params: Promise<{ id: string; bookingId: string }> }) {
  const { id, bookingId } = await params;
  const user = await requireUser();
  const detail = await getBookingDetail(id, bookingId);
  if (!detail) notFound();
  const { booking: b, payments } = detail;
  if (detail.checkIn) redirect(`/rooms/${id}/bookings/${bookingId}`);
  if (b.isBlock || b.status === "cancelled") redirect(`/rooms/${id}/bookings/${bookingId}`);

  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);
  const [room, rawMethods, usdRateInfo, usdHistory, contract] = await Promise.all([
    prisma.room.findUniqueOrThrow({ where: { id }, select: { address: true, inventoryItems: true } }),
    prisma.paymentMethod.findMany({
      where: { active: true, isBitcoin: false, ...(canSeeFinanceOnly ? {} : { financeOnly: false }) },
      orderBy: { ordering: "asc" },
      select: { id: true, name: true, adjustmentPercent: true, requiresNote: true, parentId: true },
    }),
    getCurrentUsdRate(),
    getUsdRateHistory(),
    getCurrentRoomContract(),
  ]);
  const { paid } = roomPaidTotal(payments, b.currency, usdHistory);
  const guest = b.guestName?.trim() ? b.guestName : "";

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <div className="flex flex-col gap-1">
        <Link href={`/rooms/${id}/bookings/${bookingId}`} className="text-sm text-foreground/60 hover:text-foreground">
          ← {bookingGuestLabel(b)}
        </Link>
        <h1 className="text-2xl font-bold tracking-tight">Ingreso del huésped</h1>
        <p className="text-sm text-foreground/60">
          {detail.room.name} · {fmt(b.startDate)} → {fmt(b.endDate)}
        </p>
      </div>
      <CheckInWizard
        bookingId={bookingId}
        roomId={id}
        roomName={detail.room.name}
        roomAddress={room.address}
        checkInTime={detail.room.checkInTime}
        checkOutTime={detail.room.checkOutTime}
        startLabel={fmt(b.startDate)}
        endLabel={fmt(b.endDate)}
        nights={nightsBetween(b.startDate, b.endDate)}
        currency={b.currency}
        total={b.totalAmount}
        paid={paid}
        guestName={guest}
        inventoryItems={roomInventoryItems(room.inventoryItems)}
        contract={contract}
        paymentMethods={rawMethods.map((m) => ({ ...m, adjustmentPercent: m.adjustmentPercent ? Number(m.adjustmentPercent) : undefined }))}
        usdRate={usdRateInfo?.rate ?? null}
      />
    </div>
  );
}
