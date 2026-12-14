import "server-only";
import dns from "node:dns";
import { env } from "@/lib/env";
import type {
  BookingSource,
  RawBooking,
  RawCar,
  RawLocationCatalog,
  RawOptional,
  RawPaymentGatewayCatalog,
  RawCarRate,
  RawSeason,
  SyncWindow,
} from "./types";

// El sitio de WordPress (Hostinger) resuelve a IPv4 y a IPv6 (A + AAAA). En
// Railway el egreso IPv6 hacia ese host no completa y `fetch` termina en
// `TypeError: fetch failed` / `AggregateError ETIMEDOUT` (falla la conexión
// IPv6, y a veces también el reintento). Forzamos IPv4 primero a nivel
// proceso para las resoluciones DNS de este server.
dns.setDefaultResultOrder("ipv4first");

/**
 * Transporte de producción: consume el mu-plugin `andes-sync` de WordPress por
 * REST (HTTPS + token). No expone el MySQL a internet. El plugin hace los SELECT
 * y devuelve las reservas y modelos ya normalizados a `RawBooking` / `RawCar`.
 * Ver wordpress-plugin/andes-sync.php.
 */
export class RestBookingSource implements BookingSource {
  readonly kind = "rest" as const;

  private async get<T>(path: string, params?: Record<string, string>): Promise<T> {
    const { url, token } = env.wpRest;
    const qs = params ? `?${new URLSearchParams(params).toString()}` : "";
    const res = await fetch(`${url.replace(/\/$/, "")}/${path}${qs}`, {
      headers: { "X-Andes-Token": token, Accept: "application/json" },
      cache: "no-store",
      // El sync nunca debe colgar la app: timeout defensivo.
      signal: AbortSignal.timeout(20_000),
    });
    if (!res.ok) {
      const body = await res.text().catch(() => "");
      throw new Error(`WP REST ${path} → ${res.status} ${res.statusText} ${body.slice(0, 200)}`);
    }
    return (await res.json()) as T;
  }

  async fetchBookings(window: SyncWindow): Promise<RawBooking[]> {
    const data = await this.get<{ bookings: RawBooking[] }>("bookings", {
      from: String(window.fromUnix),
      to: String(window.toUnix),
      include_standby: window.includeStandby ? "1" : "0",
    });
    // `clientName` es NOT NULL en el modelo. El plugin puede mandarlo null si el
    // admin apagó el grupo "Cliente" en sus ajustes; usamos el mismo placeholder
    // que el adaptador MySQL para que el sync no falle.
    return (data.bookings ?? []).map((b) => ({
      ...b,
      clientName: b.clientName ?? "Sin nombre",
      // Compat con plugins < v1.4.0 que no devuelven `optionals`.
      optionals: b.optionals ?? null,
      // Compat con plugins < v1.5.0 que no devuelven `paymentMethod`.
      paymentMethod: b.paymentMethod ?? null,
      // Compat con plugins < v1.7.0 que no devuelven `couponCode`.
      couponCode: b.couponCode ?? null,
      // Compat con plugins < v1.12.0 que no devuelven `receipts`.
      receipts: Array.isArray(b.receipts) ? b.receipts : null,
      // Compat con plugins < v1.13.0 (sin bloqueos de Andes).
      andesBlockId: typeof b.andesBlockId === "string" ? b.andesBlockId : null,
    }));
  }

  async fetchCars(): Promise<RawCar[]> {
    const data = await this.get<{ cars: RawCar[] }>("cars");
    // Compat con mu-plugins viejos que no devuelven baseDailyRate/avail.
    return (data.cars ?? []).map((c) => ({
      ...c,
      baseDailyRate: c.baseDailyRate ?? null,
      avail: c.avail ?? null,
      // Compat con plugins < v1.11.0.
      characteristics: Array.isArray(c.characteristics) ? c.characteristics : null,
      categories: Array.isArray(c.categories) ? c.categories : null,
    }));
  }

  async fetchSeasons(): Promise<RawSeason[]> {
    // Compat: si el mu-plugin no tiene el endpoint (404), no hay ajuste de temporada.
    try {
      const data = await this.get<{ seasons: RawSeason[] }>("seasons");
      return data.seasons ?? [];
    } catch {
      return [];
    }
  }

  async fetchRates(): Promise<RawCarRate[] | null> {
    // Compat: plugin < v1.16.0 (sin /rates, 404) o grupo "Tarifa y
    // temporadas" apagado (`rates: null`) → sin dato: no se toca lo guardado.
    try {
      const data = await this.get<{ rates: RawCarRate[] | null }>("rates");
      return Array.isArray(data.rates) ? data.rates : null;
    } catch {
      return null;
    }
  }

  async fetchOptionals(): Promise<RawOptional[]> {
    // Compat: si el plugin es < v1.4.0 (sin /optionals, 404), no hay catálogo.
    try {
      const data = await this.get<{ optionals: RawOptional[] }>("optionals");
      return data.optionals ?? [];
    } catch {
      return [];
    }
  }

  async fetchPaymentGateways(): Promise<RawPaymentGatewayCatalog | null> {
    // Compat: plugin < v1.8.0 (sin /payments, 404) o grupo "Económico" apagado
    // (`gateways: null`) → sin dato: no se marca nada como inactivo.
    try {
      const data = await this.get<{ gateways: RawPaymentGatewayCatalog["gateways"] | null; seenNames?: RawPaymentGatewayCatalog["seenNames"] }>("payments");
      if (!data.gateways) return null;
      return { gateways: data.gateways, seenNames: data.seenNames ?? [] };
    } catch {
      return null;
    }
  }

  async fetchLocationCatalog(): Promise<RawLocationCatalog | null> {
    // Compat: plugin < v1.10.0 (sin /places, 404) o grupo "Tarifa y
    // temporadas" apagado (`places: null`) → sin dato: no se toca lo guardado.
    try {
      const data = await this.get<{
        places: RawLocationCatalog["places"] | null;
        fees?: RawLocationCatalog["fees"];
        carPlaces?: RawLocationCatalog["carPlaces"];
      }>("places");
      if (!data.places) return null;
      return { places: data.places, fees: data.fees ?? [], carPlaces: data.carPlaces ?? [] };
    } catch {
      return null;
    }
  }
}
