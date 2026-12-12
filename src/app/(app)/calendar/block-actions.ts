"use server";

import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth-helpers";
import { displayName } from "@/lib/user-display";
import { buildQuoteRange } from "@/lib/quote-estimate";
import {
  createVehicleBlock,
  publishVehicleBlock,
  releaseVehicleBlock,
  updateVehicleBlock,
} from "@/lib/vehicle-blocks/server";

/**
 * Bloqueos de autos desde el Calendario (v198). Cualquier empleado los carga,
 * cambia o libera (mismo criterio que marcar un service). Devuelven `{ error }`
 * en vez de tirar: Next redacta el mensaje de un throw en producción.
 */

export type BlockActionResult = { ok: true } | { error: string };

const DAY_KEY = /^\d{4}-\d{2}-\d{2}$/;
const TIME = /^\d{2}:\d{2}$/;

function parseRange(formData: FormData): { startAt: Date; endAt: Date } | { error: string } {
  const startDate = String(formData.get("startDate") ?? "");
  const endDate = String(formData.get("endDate") ?? "");
  if (!DAY_KEY.test(startDate) || !DAY_KEY.test(endDate)) return { error: "Completá las fechas del bloqueo." };
  const time = (key: string) => {
    const v = String(formData.get(key) ?? "").trim();
    return TIME.test(v) ? v : null;
  };
  return buildQuoteRange(startDate, endDate, time("startTime"), time("endTime"));
}

function done(result: { error: string } | object): BlockActionResult {
  revalidatePath("/calendar");
  return "error" in result ? { error: result.error as string } : { ok: true };
}

export async function createBlockAction(formData: FormData): Promise<BlockActionResult> {
  const user = await requireUser();
  const range = parseRange(formData);
  if ("error" in range) return range;
  const result = await createVehicleBlock(
    { vehicleId: String(formData.get("vehicleId") ?? ""), ...range, reason: String(formData.get("reason") ?? "") },
    { id: user.id, name: displayName(user) },
  );
  return done(result);
}

export async function updateBlockAction(id: string, formData: FormData): Promise<BlockActionResult> {
  const user = await requireUser();
  const range = parseRange(formData);
  if ("error" in range) return range;
  const result = await updateVehicleBlock(
    id,
    { ...range, reason: String(formData.get("reason") ?? "") },
    { id: user.id, name: displayName(user) },
  );
  return done(result);
}

export async function releaseBlockAction(id: string): Promise<BlockActionResult> {
  const user = await requireUser();
  return done(await releaseVehicleBlock(id, { id: user.id, name: displayName(user) }));
}

/** "Reintentar" a mano lo que el sync reintenta solo cada 15 minutos. */
export async function retryBlockAction(id: string): Promise<BlockActionResult> {
  const user = await requireUser();
  await publishVehicleBlock(id, displayName(user));
  return done({});
}
