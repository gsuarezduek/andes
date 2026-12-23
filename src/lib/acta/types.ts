import type { Dictionary } from "@/lib/i18n";
import type { Settlement } from "@/lib/settlement";
import type { ContractText } from "@/lib/contract-text";
import type { Currency } from "@/lib/currency";

export type ActaRow = { label: string; value: string };
export type ActaChecklist = { label: string; status: "ok" | "fail" };
export type ActaDamage = { view: string; description?: string | null; posX?: number; posY?: number };

export type ActaData = {
  kind: "handover" | "return";
  dict: Dictionary;
  company: {
    name: string;
    legalName: string;
    cuit: string;
    address: string;
    phone: string;
    web: string;
  };
  dateStr: string;
  /** Hora real en que volvió el auto (solo devolución, y solo si se registró):
   *  es el respaldo del cargo por devolución tardía, que la fecha del acta no
   *  da — la recepción puede haberse hecho horas después. */
  returnedAtStr?: string;
  registeredBy?: string | null;
  vehicleLabel: string;
  plate: string;
  clientRows: ActaRow[];
  /** Conductores autorizados (titular + adicionales), por nombre. */
  authorizedDrivers?: string[];
  termRows: ActaRow[];
  km: number;
  fuelLevel: number;
  /** Divisiones del tanque de este vehículo (para mostrar N/max). */
  fuelLevels: number;
  comparison?: {
    handoverKm: number;
    returnKm: number;
    kmDriven: number;
    handoverFuel: number;
    returnFuel: number;
    fuelDiff: number;
    newDamages: number;
  };
  settlement?: Settlement;
  /** Moneda de los importes de la liquidación: la del contrato (v279). */
  settlementCurrency?: Currency;
  /** Dólar de respaldo para un pago sin valor en dólares congelado (el de la conversión). */
  settlementUsdRate?: number;
  checklist: ActaChecklist[];
  /** Daños detectados en ESTA inspección (se marcan en rojo en el croquis). */
  damages: ActaDamage[];
  /** Daños activos previos a esta inspección (en ámbar en el croquis) — para
   *  que el croquis del acta siempre refleje el estado real del auto, no solo
   *  lo que se cargó en esta entrega/devolución puntual. */
  existingDamages: ActaDamage[];
  observations?: string | null;
  signerName?: string | null;
  signatureDataUri?: string;
  photoDataUris: string[];
  /** Fotos de la inspección que no entraron en el PDF (tope de seguridad
   *  `MAX_PHOTOS_IN_PDF`); se avisa con una línea para que no parezcan perdidas. */
  photosOmitted?: number;
  /** Condiciones generales que firmó esta inspección (su `ContractVersion`,
   *  o el texto original del sistema si es null), en el idioma del acta. */
  contract: ContractText;
};
