import type { PaymentMethodOwnership } from "@prisma/client";

/** Una cuenta que ofrece el campo de costo de un mantenimiento (ver `MaintenanceCostField`). */
export type CostAccountOption = {
  id: string;
  name: string;
  requiresNote: boolean;
  ownership: PaymentMethodOwnership;
  parentId?: string | null;
};

/** Lo que necesita `MaintenanceCostField`; se arma con `getMaintenanceCostOptions`. */
export type MaintenanceCostOptions = {
  accounts: CostAccountOption[];
  categories: { id: string; name: string }[];
};

export const EMPTY_MAINTENANCE_COST_OPTIONS: MaintenanceCostOptions = { accounts: [], categories: [] };
