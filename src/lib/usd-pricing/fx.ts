/**
 * Dólar de precios (v267): blue de venta, automático desde una API y
 * editable a mano. Es otro que el de Caja (`UsdRate`): este solo pasa los
 * precios en dólares a pesos. Puro (los lectores de las respuestas de las
 * APIs y la regla de cuál vale); la consulta está en `fx-server.ts`.
 */

export type FxSource = "dolarapi" | "bluelytics" | "manual";

export const FX_SOURCE_LABELS: Record<FxSource, string> = {
  dolarapi: "dolarapi.com",
  bluelytics: "bluelytics.com.ar",
  manual: "a mano",
};

/** Cada cuánto se vuelve a consultar la API (lo dispara el cron del sync, cada 15 min). */
export const FX_REFRESH_MS = 60 * 60 * 1000;

export const DOLARAPI_BLUE_URL = "https://dolarapi.com/v1/dolares/blue";
export const BLUELYTICS_URL = "https://api.bluelytics.com.ar/v2/latest";

function validRate(n: unknown): number | null {
  const v = typeof n === "string" ? Number(n) : n;
  return typeof v === "number" && Number.isFinite(v) && v >= 1 && v < 1_000_000 ? Math.round(v * 100) / 100 : null;
}

/** dolarapi.com `/v1/dolares/blue`: `{ casa: "blue", compra, venta, fechaActualizacion }` (verificado el 21/12/2026). */
export function parseDolarApiBlue(json: unknown): number | null {
  if (!json || typeof json !== "object") return null;
  const o = json as Record<string, unknown>;
  if (o.casa != null && o.casa !== "blue") return null;
  return validRate(o.venta);
}

/** bluelytics `/v2/latest`: `{ blue: { value_buy, value_sell, value_avg } }` (verificado el 21/12/2026). */
export function parseBluelyticsBlue(json: unknown): number | null {
  if (!json || typeof json !== "object") return null;
  const blue = (json as Record<string, unknown>).blue;
  if (!blue || typeof blue !== "object") return null;
  return validRate((blue as Record<string, unknown>).value_sell);
}

export type FxState = {
  mode: "auto" | "manual";
  /** El que vale ahora para pasar los precios a pesos. null si no hay ninguno. */
  rate: number | null;
  source: FxSource | null;
  /** Desde cuándo vale ese valor. */
  since: Date | null;
  /** Último valor de la API (aunque esté fijado a mano). */
  autoRate: number | null;
  autoSource: FxSource | null;
  autoSince: Date | null;
  manualRate: number | null;
  manualSetByName: string | null;
  lastCheckedAt: Date | null;
  lastError: string | null;
};

/** Cuál vale: el fijado a mano si está en manual (y hay valor); si no, el último de la API. */
export function resolveFx(input: {
  mode: string;
  manualRate: number | null;
  manualSetAt: Date | null;
  manualSetByName: string | null;
  lastAuto: { rate: number; source: string; createdAt: Date } | null;
  lastCheckedAt: Date | null;
  lastError: string | null;
}): FxState {
  const auto = input.lastAuto;
  const autoSource = auto && (auto.source === "dolarapi" || auto.source === "bluelytics") ? auto.source : null;
  const manual = input.mode === "manual" && input.manualRate != null;
  return {
    mode: manual ? "manual" : "auto",
    rate: manual ? input.manualRate : (auto?.rate ?? null),
    source: manual ? "manual" : autoSource,
    since: manual ? input.manualSetAt : (auto?.createdAt ?? null),
    autoRate: auto?.rate ?? null,
    autoSource,
    autoSince: auto?.createdAt ?? null,
    manualRate: input.manualRate,
    manualSetByName: input.manualSetByName,
    lastCheckedAt: input.lastCheckedAt,
    lastError: input.lastError,
  };
}

/** ¿Toca volver a consultar la API? */
export function fxRefreshDue(lastCheckedAt: Date | null, now: Date): boolean {
  return lastCheckedAt == null || now.getTime() - lastCheckedAt.getTime() >= FX_REFRESH_MS;
}
