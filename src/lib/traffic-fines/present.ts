import "server-only";
import { formatMoney } from "@/lib/contract";
import { formatDate, formatDateTime } from "@/lib/datetime";
import { vehicleLabelWithPlate } from "@/lib/vehicle-ui";
import { jurisdictionLabel } from "@/lib/traffic-fines/jurisdictions";
import type { FineView } from "@/lib/traffic-fines/server";
import type { FineItem } from "@/lib/traffic-fines/view";

export function fineWhenLabel(f: { occurredAt: Date; hasTime: boolean }): string {
  return f.hasTime ? formatDateTime(f.occurredAt) : `${formatDate(f.occurredAt)} (sin hora)`;
}

export function toFineItem(f: FineView): FineItem {
  return {
    id: f.id,
    vehicleId: f.vehicleId,
    vehicleLabel: vehicleLabelWithPlate(f.vehicle),
    jurisdictionLabel: jurisdictionLabel(f.jurisdiction),
    actaNumber: f.actaNumber,
    whenLabel: fineWhenLabel(f),
    place: f.place,
    description: f.description,
    amountLabel: f.amount != null ? formatMoney(Number(f.amount), "ars") : null,
    amountInput: f.amount != null ? String(Number(f.amount)) : "",
    source: f.source,
    status: f.status,
    notes: f.notes,
    rental: f.rental
      ? {
          id: f.rental.id,
          clientName: f.rental.clientName,
          clientPhone: f.rental.clientPhone,
          periodLabel: `${formatDateTime(f.rental.startAt)} → ${formatDateTime(f.rental.endAt)}`,
        }
      : null,
    rentalSetByName: f.rentalSetByName,
    candidates: f.candidates,
    rentalOptions: f.rentalOptions,
    createdLabel: `${f.createdByName} · ${formatDateTime(f.createdAt)}`,
    statusChangedLabel: f.statusChangedAt ? `${f.statusChangedByName ?? "—"} · ${formatDateTime(f.statusChangedAt)}` : null,
    lastSeenLabel: f.lastSeenAt ? formatDateTime(f.lastSeenAt) : null,
  };
}
