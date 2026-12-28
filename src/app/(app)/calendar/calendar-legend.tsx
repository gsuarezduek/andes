import { HelpTip } from "@/components/ui/help-tip";
import { VerifiedIcon } from "@/components/ui/icons";

/**
 * Guía de colores de las barras del Calendario, detrás de un botón
 * «Leyenda» con popover (v284): en desktop ocupaba una fila entera de 14
 * ítems arriba de la grilla, y en mobile varias.
 */
export function CalendarLegend({ showRooms }: { showRooms: boolean }) {
  return (
    <HelpTip
      label="Leyenda del calendario"
      className="shrink-0"
      panelClassName="w-72"
      triggerClassName="flex h-9 items-center gap-1.5 rounded-lg border border-foreground/15 px-2.5 text-sm font-medium hover:bg-foreground/5"
      trigger={
        <>
          <span className="flex -space-x-1" aria-hidden>
            <span className="size-2.5 rounded-full bg-emerald-600 ring-1 ring-background" />
            <span className="size-2.5 rounded-full bg-amber-400 ring-1 ring-background" />
            <span className="size-2.5 rounded-full bg-orange-500 ring-1 ring-background" />
          </span>
          Leyenda
        </>
      }
    >
      <span className="flex flex-col gap-1.5">
        <Item swatch={<span className="inline-block h-3 w-3 rounded bg-emerald-600/90" />} label="Activo" />
        <Item swatch={<span className="inline-block h-3 w-3 rounded bg-amber-400" />} label="Confirmado (pagado)" />
        <Item swatch={<span className="inline-block h-3 w-3 rounded bg-orange-500" />} label="Pendiente" />
        <Item swatch={<span className="inline-block h-3 w-3 rounded bg-red-600/90" />} label="Cancelado" />
        <Item swatch={<span className="inline-block h-3 w-3 rounded bg-slate-400/90" />} label="Finalizado" />
        <Item swatch={<span className="inline-block h-3 w-3 rounded bg-blue-600/90" />} label="En service" />
        <Item
          swatch={<span className="inline-block h-3 w-3 rounded border border-blue-600/30 bg-blue-600/10" />}
          label="Fuera de servicio (fila)"
        />
        <Item
          swatch={
            <span className="inline-block h-3 w-3 rounded bg-[repeating-linear-gradient(135deg,rgb(71_85_105)_0_3px,rgb(100_116_139)_3px_6px)]" />
          }
          label="Auto bloqueado (sin reserva)"
        />
        <Item
          swatch={
            <span className="inline-flex size-4 items-center justify-center rounded-full bg-white text-emerald-700 ring-1 ring-emerald-700/40">
              <VerifiedIcon className="size-2.5" />
            </span>
          }
          label="Verificada por un admin"
        />
        <Item swatch={<span className="inline-block h-1.5 w-3 rounded-full bg-purple-500" />} label="Temporada con aumento (día)" />
        <Item swatch={<span className="inline-block h-3 w-3 rounded bg-yellow-400/60 ring-1 ring-yellow-500/40" />} label="Feriado / día especial" />
        <Item
          swatch={<span className="inline-block h-3 w-3 rounded border-2 border-dashed border-orange-500 bg-orange-500/20" />}
          label="Presupuesto (borrador)"
        />
        {showRooms ? (
          <>
            <Item swatch={<span className="inline-block h-3 w-3 rounded bg-teal-600" />} label="Habitación (Airbnb/Booking/directa)" />
            <Item swatch={<span className="inline-block h-3 w-3 rounded bg-slate-500/70" />} label="Habitación bloqueada" />
          </>
        ) : null}
        <span className="mt-1 block border-t border-foreground/10 pt-2 text-foreground/60">
          Lugar: OFI oficina · AER aeropuerto · HOT hotel · OTR otros
        </span>
        <span className="hidden text-foreground/60 sm:block">
          Para moverte: arrastrá la grilla con el mouse, o Shift + rueda
        </span>
      </span>
    </HelpTip>
  );
}

function Item({ swatch, label }: { swatch: React.ReactNode; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      {swatch} {label}
    </span>
  );
}
