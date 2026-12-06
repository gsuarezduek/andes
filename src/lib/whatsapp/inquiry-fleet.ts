import "server-only";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { vehicleBrandModel } from "@/lib/vehicle-ui";
import { findAvailableVehicles, isPriceConfirmedForDate, parseAvailabilityRange } from "@/lib/whatsapp/bot/availability";
import type { InquiryData } from "@/lib/whatsapp/classification-parse";

export type FleetOption = {
  /** Primera unidad libre de ese modelo: la que se usa al cotizar o reservar. */
  vehicleId: string;
  label: string;
  units: number;
  total: number | null;
  days: number | null;
  /** Es el auto que nombró el cliente. */
  requested: boolean;
};

export type InquiryFleet = { ok: true; options: FleetOption[] } | { ok: false; error: string };

const words = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2);

/**
 * Autos libres para las fechas de una consulta, agrupados por modelo y con el
 * que pidió primero. Con las dos horas dichas se respeta el horario; si no, el
 * auto tiene que estar libre los días completos.
 */
export async function getInquiryFleet(inquiry: InquiryData, now = new Date()): Promise<InquiryFleet> {
  const { startDate, endDate, pickupTime, returnTime } = inquiry;
  if (!startDate || !endDate) return { ok: false, error: "Faltan las fechas para ver qué autos hay libres." };
  const parsed = parseAvailabilityRange(startDate, endDate, now);
  if (!parsed.ok) return parsed;
  const exact =
    pickupTime && returnTime
      ? {
          startUtc: mendozaWallTimeToUtc(`${startDate}T${pickupTime}`),
          endUtc: mendozaWallTimeToUtc(`${endDate}T${returnTime}`),
        }
      : null;
  const available = await findAvailableVehicles({
    startDate,
    endDate,
    range: exact && exact.endUtc > exact.startUtc ? exact : parsed.range,
    priceConfirmed: isPriceConfirmedForDate(parsed.range.startUtc, now),
    now,
  });
  const asked = words(inquiry.carCategory ?? "");
  const byModel = new Map<string, FleetOption>();
  for (const { vehicle, quote } of available) {
    const label = vehicleBrandModel(vehicle);
    const seen = byModel.get(label);
    if (seen) seen.units += 1;
    else {
      byModel.set(label, {
        vehicleId: vehicle.id,
        label,
        units: 1,
        total: quote?.listTotal ?? null,
        days: quote?.days ?? null,
        requested: words(label).some((w) => asked.includes(w)),
      });
    }
  }
  const options = [...byModel.values()].sort((a, b) => Number(b.requested) - Number(a.requested));
  return { ok: true, options };
}
