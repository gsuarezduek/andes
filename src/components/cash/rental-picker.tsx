"use client";

import { useMemo, useState } from "react";
import type { RentalPickerOption, RoomBookingPickerOption } from "@/lib/cash";

const MAX_MATCHES = 8;

type CombinedOption = {
  kind: "rental" | "room";
  id: string;
  label: string;
  searchable: string;
};

function combineOptions(
  options: RentalPickerOption[],
  roomBookingOptions: RoomBookingPickerOption[],
): CombinedOption[] {
  const rentals: CombinedOption[] = options.map((o) => ({
    kind: "rental",
    id: o.id,
    label: o.label,
    searchable: `${o.clientName} ${o.bookingId ?? ""} ${o.vehicleName ?? ""}`.toLowerCase(),
  }));
  const rooms: CombinedOption[] = roomBookingOptions.map((o) => ({
    kind: "room",
    id: o.id,
    label: o.label,
    searchable: `${o.guestName} ${o.roomName}`.toLowerCase(),
  }));
  return [...rentals, ...rooms];
}

export type RentalPickerSelection = { kind: "rental" | "room"; id: string };

export function RentalPicker({
  options,
  roomBookingOptions = [],
  initial = null,
  label = "Reserva (opcional)",
  onChange,
  onSelect,
}: {
  options: RentalPickerOption[];
  /** Reservas de habitación candidatas (ver `getRoomBookingPickerOptions`) — opcional, solo donde aplica. */
  roomBookingOptions?: RoomBookingPickerOption[];
  /** Reserva ya vinculada (ej. al editar) — puede no estar en `options` (que
   *  solo trae candidatas recientes) y aun así se muestra preseleccionada. */
  initial?: RentalPickerOption | null;
  /** Label del campo — por default dice "(opcional)"; los callers donde la
   *  reserva es obligatoria (ej. Permisos) lo pisan. La obligatoriedad real
   *  la valida el server action, esto es solo el texto. */
  label?: string;
  /** Avisa la reserva de auto elegida (`null` si se quita o es una habitación). */
  onChange?: (rentalId: string | null) => void;
  /**
   * Avisa cualquier elección, de auto o de habitación (`null` al quitarla):
   * el alta de Caja la usa para completar el detalle (v213).
   */
  onSelect?: (selection: RentalPickerSelection | null) => void;
}) {
  const combined = useMemo(() => combineOptions(options, roomBookingOptions), [options, roomBookingOptions]);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<CombinedOption | null>(
    initial ? { kind: "rental", id: initial.id, label: initial.label, searchable: "" } : null,
  );
  const [open, setOpen] = useState(false);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return combined.filter((o) => o.searchable.includes(q)).slice(0, MAX_MATCHES);
  }, [query, combined]);

  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-sm font-medium text-foreground/80">{label}</span>
      <input type="hidden" name="rentalId" value={selected?.kind === "rental" ? selected.id : ""} />
      <input type="hidden" name="roomBookingId" value={selected?.kind === "room" ? selected.id : ""} />
      {selected ? (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-foreground/15 px-3 py-2 text-sm">
          <span className="min-w-0 truncate">{selected.label}</span>
          <button
            type="button"
            onClick={() => {
              setSelected(null);
              setQuery("");
              onChange?.(null);
              onSelect?.(null);
            }}
            className="shrink-0 text-xs text-foreground/50"
          >
            Quitar
          </button>
        </div>
      ) : (
        <div className="relative">
          <input
            type="text"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setOpen(true);
            }}
            onFocus={() => setOpen(true)}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
            placeholder={
              roomBookingOptions.length > 0
                ? "Cliente, auto, habitación o N° de reserva…"
                : "Cliente, auto o N° de reserva…"
            }
            className="h-11 w-full rounded-lg border border-foreground/15 bg-transparent px-3 text-base outline-none focus:border-foreground/40"
          />
          {open && matches.length > 0 && (
            <ul className="absolute z-20 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-foreground/10 bg-background py-1 shadow-lg">
              {matches.map((o) => (
                <li key={`${o.kind}-${o.id}`}>
                  <button
                    type="button"
                    onClick={() => {
                      setSelected(o);
                      setQuery("");
                      setOpen(false);
                      onChange?.(o.kind === "rental" ? o.id : null);
                      onSelect?.({ kind: o.kind, id: o.id });
                    }}
                    className="block w-full px-3 py-2 text-left text-sm hover:bg-foreground/5"
                  >
                    {o.label}
                  </button>
                </li>
              ))}
            </ul>
          )}
          {open && query.trim() && matches.length === 0 && (
            <p className="absolute z-20 mt-1 w-full rounded-lg border border-foreground/10 bg-background px-3 py-2 text-sm text-foreground/50 shadow-lg">
              Sin coincidencias.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
