/**
 * Caja y tipo de un auto para mostrar (ficha, bot). Pura (v156).
 * La caja viene de VikRentCar (`Vehicle.transmission`, sync con plugin
 * v1.11.0); mientras no llegue, se deduce del nombre del modelo
 * ("… Automático") — si no dice nada, queda sin dato (no se asume manual).
 */
import { transmissionFromName } from "@/lib/sync/car-attributes";

type SpecInput = { brand: string; model: string; transmission: "manual" | "automatic" | null; isSuv: boolean; isTruck: boolean };

export function vehicleTransmission(v: SpecInput): "manual" | "automatic" | null {
  return v.transmission ?? transmissionFromName(`${v.brand} ${v.model}`);
}

export function transmissionLabel(t: "manual" | "automatic" | null): string | null {
  return t === "automatic" ? "Automática" : t === "manual" ? "Manual" : null;
}

/** "SUV" o "Camioneta" (las camionetas tienen otra franquicia y otro pack de km); null para un auto común. */
export function vehicleTypeLabel(v: Pick<SpecInput, "isSuv" | "isTruck">): string | null {
  return v.isTruck ? "Camioneta" : v.isSuv ? "SUV" : null;
}
