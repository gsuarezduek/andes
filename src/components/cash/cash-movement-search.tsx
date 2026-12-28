"use client";

import { useEffect, useMemo, useState } from "react";
import type { PaymentMethodOwnership } from "@prisma/client";
import { MovementRow } from "@/components/cash/movement-row";
import { parseJsonWithDates } from "@/lib/client/json-dates";
import type { CashMovementRow } from "@/lib/cash";

type PaymentMethodOption = { id: string; name: string; requiresNote?: boolean; ownership: PaymentMethodOwnership };

const MAX_RESULTS = 15;

/**
 * Buscador de un movimiento puntual por nombre de cliente, N° de reserva de
 * VikRentCar, o texto del detalle — filtra client-side sobre los últimos
 * movimientos, sin acotar al período visible (ver `getCashSearchIndex`). Esa
 * lista se pide recién al tocar el cuadro (v302): bajarla con la página pesaba
 * más que todo el resto de Caja. `refreshKey` cambia cada vez que el servidor
 * vuelve a armar la página (ej. al editar un resultado): ahí se pide de nuevo. No navega ni cambia el período de abajo;
 * solo muestra los resultados acá mismo. Cada resultado es un `MovementRow`:
 * tocarlo abre el detalle con Editar/Eliminar (cualquier rol).
 */
export function CashMovementSearch({
  refreshKey,
  paymentMethods,
  expenseCategories,
}: {
  refreshKey: string;
  paymentMethods: PaymentMethodOption[];
  expenseCategories: { id: string; name: string }[];
}) {
  const [query, setQuery] = useState("");
  const [wanted, setWanted] = useState(false);
  const [loaded, setLoaded] = useState<{ key: string; rows: CashMovementRow[] } | null>(null);
  const [failed, setFailed] = useState(false);

  const needsLoad = wanted && !failed && loaded?.key !== refreshKey;
  useEffect(() => {
    if (!needsLoad) return;
    const abort = new AbortController();
    fetch("/api/caja/search-index", { signal: abort.signal, cache: "no-store" })
      .then(async (res) => {
        if (!res.ok) throw new Error(`search-index ${res.status}`);
        const { rows } = parseJsonWithDates<{ rows: CashMovementRow[] }>(await res.text());
        if (!abort.signal.aborted) setLoaded({ key: refreshKey, rows });
      })
      .catch(() => {
        if (!abort.signal.aborted) setFailed(true);
      });
    return () => abort.abort();
  }, [needsLoad, refreshKey]);

  const index = loaded?.rows;
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q || !index) return [];
    return index
      .filter(
        (m) =>
          m.description.toLowerCase().includes(q) ||
          (m.rentalClientName?.toLowerCase().includes(q) ?? false) ||
          (m.rentalBookingId?.includes(q) ?? false),
      )
      .slice(0, MAX_RESULTS);
  }, [query, index]);

  return (
    <div className="flex flex-col gap-2">
      <input
        type="text"
        value={query}
        onFocus={() => {
          setWanted(true);
          setFailed(false);
        }}
        onChange={(e) => {
          setWanted(true);
          setQuery(e.target.value);
        }}
        placeholder="Buscar por cliente o N° de reserva…"
        className="h-11 w-full rounded-lg border border-foreground/15 bg-transparent px-3 text-base outline-none focus:border-foreground/40"
      />
      {query.trim() &&
        (!index ? (
          <p
            role="status"
            className="flex items-center justify-between gap-3 rounded-lg border border-foreground/10 px-3 py-2 text-sm text-foreground/50"
          >
            {failed ? "No se pudo buscar. Revisá la conexión." : "Buscando…"}
            {failed && (
              <button type="button" onClick={() => setFailed(false)} className="font-medium text-foreground underline">
                Reintentar
              </button>
            )}
          </p>
        ) : matches.length === 0 ? (
          <p className="rounded-lg border border-foreground/10 px-3 py-2 text-sm text-foreground/50">
            Sin coincidencias.
          </p>
        ) : (
          <ul className="flex flex-col gap-2">
            {matches.map((m) => (
              <MovementRow
                key={m.id}
                movement={m}
                tone={m.type === "income" ? "emerald" : "red"}
                paymentMethods={paymentMethods}
                expenseCategories={expenseCategories}
              />
            ))}
          </ul>
        ))}
    </div>
  );
}
