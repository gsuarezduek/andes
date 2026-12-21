import "server-only";
import { env } from "@/lib/env";
import type { BookingSource, RawBooking, RawOptional } from "./types";
import { createBookingSource } from "./source";
import { upsertBooking } from "./booking-upsert";
import { syncCarRates } from "./car-rates";
import { applyWebRateRule } from "@/lib/web-rate-rule-server";
import { syncPricingPublish } from "@/lib/usd-pricing/publish-server";
import { syncWpPaymentGateways } from "./payment-gateways-sync";
import { syncLocationCatalog } from "./location-catalog-sync";
import { syncOptionalsCatalog } from "./optionals-catalog-sync";
import { attachBookingLinks } from "@/lib/booking-links/attach";
import { reconcileWebBlockOrders, retryPendingVehicleBlocks } from "@/lib/vehicle-blocks/server";
import { reconcileRentalHoldOrders, syncRentalWebHolds } from "@/lib/rental-web-hold/server";
import { syncWebOrderEdits } from "@/lib/web-order-edit/server";
import { recordLog, buildMessage, errMsg, type SyncSummary } from "./log";

export type { SyncSummary };

/**
 * Motor de sincronización VikRentCar → Andes (Fase 5).
 *
 * Estrategia (ver docs/wordpress-mapping.md §Reglas de sincronización):
 *  - Ventana móvil sobre `ritiro`/`consegna` (orders no tiene columna "modificado").
 *  - Importa `confirmed` como `reserved`. `cancelled` cancela el rental local
 *    **solo si aún no tiene inspección** (una entrega firmada es inmutable).
 *  - Mapea la unidad por par (idcar, carindex); `carindex` NULL → sin vehículo.
 *  - Nunca pisa datos cargados por el empleado (pricing, licencia, patente).
 *  - Registra cada corrida en `sync_logs`.
 */
export async function runBookingSync(source?: BookingSource): Promise<SyncSummary> {
  const src = source ?? createBookingSource();
  const now = Math.floor(Date.now() / 1000);
  const window = {
    fromUnix: now - env.sync.daysBack * 86_400,
    toUnix: now + env.sync.daysForward * 86_400,
    includeStandby: env.sync.includeStandby,
  };

  let imported = 0;
  let updated = 0;
  let cancelled = 0;
  let skipped = 0;
  let errors = 0;
  const problems: string[] = [];

  let bookings: RawBooking[];
  try {
    bookings = await src.fetchBookings(window);
  } catch (e) {
    await src.close?.();
    const message = `Fallo al leer reservas (${src.kind}): ${errMsg(e)}`;
    await recordLog("error", 0, 0, 1, message);
    return { result: "error", imported: 0, updated: 0, cancelled: 0, skipped: 0, errors: 1, message };
  }

  // Catálogo de opcionales (para resolver packs de km / mejora de seguro por
  // reserva). Best-effort: si falla, se importa sin opcionales.
  let optionals: RawOptional[] = [];
  try {
    optionals = await src.fetchOptionals();
  } catch {
    optionals = [];
  }

  // Bloqueos de autos cargados desde Andes (v198): nunca son reservas.
  const blockOrders = bookings.filter((b) => b.andesBlockId);
  bookings = bookings.filter((b) => !b.andesBlockId);

  try {
    // Primero las que traen unidad de la web y después las que no, por fecha de
    // retiro: así la asignación automática (v133) elige sobre las unidades ya
    // ocupadas y la reserva más próxima elige primero.
    const ordered = [...bookings].sort(
      (a, b) => Number(a.carindex == null) - Number(b.carindex == null) || a.startUnix - b.startUnix,
    );
    for (const b of ordered) {
      try {
        const outcome = await upsertBooking(b, optionals);
        if (outcome === "imported") imported++;
        else if (outcome === "updated") updated++;
        else if (outcome === "cancelled") cancelled++;
        else skipped++;
      } catch (e) {
        errors++;
        problems.push(`orden #${b.wpBookingId}: ${errMsg(e)}`);
      }
    }
    // Bloqueos de autos (v198): acomodar Andes con lo que vio la web y
    // publicar los cambios pendientes o fallidos (best-effort).
    try {
      await reconcileWebBlockOrders(blockOrders);
      const retried = await retryPendingVehicleBlocks();
      if (retried.failed > 0) problems.push(`bloqueos: ${retried.failed} sin publicar en la web`);
    } catch (e) {
      problems.push(`bloqueos: ${errMsg(e)}`);
    }
    // Reservas manuales en la web (v201): mismo criterio que los bloqueos.
    try {
      await reconcileRentalHoldOrders(blockOrders);
      const held = await syncRentalWebHolds();
      if (held.failed > 0) problems.push(`reservas manuales: ${held.failed} sin bloquear en la web`);
    } catch (e) {
      problems.push(`reservas manuales en la web: ${errMsg(e)}`);
    }
    // Reservas de la web cambiadas en Andes (v216): su orden de VikRentCar
    // toma las fechas, el auto y el total de Andes (best-effort).
    try {
      const edited = await syncWebOrderEdits();
      if (edited.failed > 0) problems.push(`reservas de la web: ${edited.failed} cambios sin llegar a VikRentCar`);
    } catch (e) {
      problems.push(`cambios a reservas de la web: ${errMsg(e)}`);
    }
    // Links de reserva del bot (v172): vincular las órdenes que salieron de un
    // link y liberar su bloqueo (best-effort).
    try {
      await attachBookingLinks(bookings);
    } catch (e) {
      problems.push(`links de reserva: ${errMsg(e)}`);
    }
    // Refrescar la tarifa por día de cada modelo (best-effort: no debe tumbar el
    // sync de reservas). Reusa la misma conexión; no la cierra (lo hace el finally).
    try {
      await syncCarRates(src);
    } catch (e) {
      problems.push(`tarifas: ${errMsg(e)}`);
    }
    // Tabla de precios por días de la web según la regla de alquiler largo
    // (v221, solo con la llave prendida en Vehículos → Tarifas).
    try {
      const rule = await applyWebRateRule("Andes (sync)");
      if (rule.error) problems.push(`regla de precios en la web: ${rule.error}`);
    } catch (e) {
      problems.push(`regla de precios en la web: ${errMsg(e)}`);
    }
    // Precios en USD (v268): reintenta una publicación pendiente o fallida y
    // republica sola si el dólar de precios se movió más de 2 % (nunca tira).
    try {
      const usd = await syncPricingPublish();
      if (usd.error) problems.push(`precios en USD en la web: ${usd.error}`);
    } catch (e) {
      problems.push(`precios en USD en la web: ${errMsg(e)}`);
    }
    // Métodos de pago activos en VikRentCar (best-effort, igual que las tarifas).
    try {
      await syncWpPaymentGateways(src);
    } catch (e) {
      problems.push(`métodos de pago: ${errMsg(e)}`);
    }
    // Catálogo de opcionales (packs de km) para avisar si no coincide con Configuración (best-effort).
    try {
      await syncOptionalsCatalog(optionals);
    } catch (e) {
      problems.push(`opcionales: ${errMsg(e)}`);
    }
    // Lugares y costos de traslado para el presupuestador (best-effort).
    try {
      await syncLocationCatalog(src);
    } catch (e) {
      problems.push(`lugares y traslados: ${errMsg(e)}`);
    }
  } finally {
    await src.close?.();
  }

  const result = errors === 0 ? "success" : imported + updated + cancelled > 0 ? "partial" : "error";
  const message = buildMessage({ total: bookings.length, imported, updated, cancelled, skipped, errors, problems });
  await recordLog(result, imported + cancelled, updated, errors, message);
  return { result, imported, updated, cancelled, skipped, errors, message };
}
