import type { FineStatus } from "@/lib/traffic-fines/status";

/** Multa ya formateada para los componentes de cliente (sin Decimal ni Date). */
export type FineItem = {
  id: string;
  vehicleId: string;
  vehicleLabel: string;
  jurisdictionLabel: string;
  actaNumber: string;
  whenLabel: string;
  place: string | null;
  description: string | null;
  amountLabel: string | null;
  /** Monto para editar ("60000", "1234.5"), vacío si no tiene. */
  amountInput: string;
  source: "auto" | "manual";
  status: FineStatus;
  notes: string | null;
  rental: { id: string; clientName: string; clientPhone: string | null; periodLabel: string } | null;
  rentalSetByName: string | null;
  candidates: { id: string; label: string }[];
  rentalOptions: { id: string; label: string }[];
  createdLabel: string;
  statusChangedLabel: string | null;
  lastSeenLabel: string | null;
};
