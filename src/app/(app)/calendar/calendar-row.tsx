import { IntentLink } from "@/components/ui/intent-link";
import type { CalendarBar, CalendarBlockBar, CalendarColumn, CalendarNote, CalendarQuoteBar, CalendarRow } from "@/lib/calendar";
import { formatTime } from "@/lib/datetime";
import { formatArs } from "@/lib/contract";
import { VerifiedIcon } from "@/components/ui/icons";
import { barClasses, bookingLinkBarLabel, paymentBorderClasses, quoteBarClasses } from "./bar-style";
import { LABEL_W_CLASS, QUOTE_TRACK_H } from "./calendar-constants";

/** Ícono de "reserva verificada" (ver v53) — mismo marcado en la vista
 *  ancha (al lado del nombre, centro de la barra) y la angosta. */
function VerifiedBadge() {
  return (
    <span
      className="flex size-4 shrink-0 items-center justify-center rounded-full bg-white text-emerald-700 shadow-sm ring-1 ring-emerald-700/40"
      title="Verificada"
      role="img"
      aria-label="Verificada"
    >
      <VerifiedIcon className="size-2.5" />
    </span>
  );
}

/**
 * Qué mostrar en una barra de alquiler según el ancho real que le toca (en
 * píxeles, ya conocido en el servidor/cliente a partir de `span`×`colW` —
 * sin medir el DOM): la hora de retiro/devolución (con su código de lugar
 * pegado — OFI/AER/HOT/OTR, ver `src/lib/place-code.ts`) nunca se sacrifica,
 * el nombre del cliente es lo único que se recorta o se saca del todo cuando
 * no entra. Pedido del dueño: el lugar de retiro/devolución importa más que
 * el nombre del cliente, así que viaja siempre junto a la hora en los 3
 * niveles — "si no entran los horarios y el nombre, la prioridad es la hora
 * (con su lugar); si hay espacio, mostramos todo".
 * - `full`: horario+lugar de retiro a la izquierda, cliente centrado
 *   (truncado si hace falta), horario+lugar de devolución a la derecha —
 *   una sola línea.
 * - `times`: ya no entra ni un nombre truncado junto a los dos horarios;
 *   se muestran solo los dos horarios (con su lugar), uno a cada punta.
 * - `compact`: ni eso entra en una sola línea (ej. un alquiler de 1 solo
 *   día con columnas angostas) — los dos horarios apilados, aprovechando
 *   el alto de la fila en vez del ancho.
 */
export type BarContentTier = "full" | "times" | "compact";

export function barContentTier(barWidth: number): BarContentTier {
  if (barWidth >= 110) return "full";
  if (barWidth >= 70) return "times";
  return "compact";
}

/**
 * Si alguna barra de la fila cae en el tier "compact" (alquiler de 1 solo
 * día, muy poco ancho para hora+lugar en las 2 puntas), la fila entera se
 * dibuja el doble de alta (ver `Row`). Pedido del dueño: mejor más alto que
 * más ancho — ensanchar la columna afectaría las 90 columnas del Calendario
 * entero, no solo donde hace falta.
 */
export function rowHasCompactBar(bars: { span: number }[], colW: number): boolean {
  return bars.some((b) => barContentTier(b.span * colW - 4) === "compact");
}

/**
 * Alto de la franja de barras de una fila y de cada carril. La fila mide
 * `rowH` por carril, con un mínimo de 2 carriles de alto si hay una barra
 * "compact" — nunca las dos cosas multiplicadas (antes, 2 carriles con un
 * alquiler de 1 día daban 4× el alto normal). Si la barra "compact" queda en
 * un carril de alto normal (fila con 2+ carriles), se dibuja con la variante
 * apretada (`roomy: false`): una línea por punta, fuente más chica.
 */
export function rowLayout(
  laneCount: number,
  hasCompact: boolean,
  rowH: number,
): { barsH: number; laneH: number; roomy: boolean } {
  const lanes = Math.max(laneCount, 1);
  const barsH = rowH * Math.max(lanes, hasCompact ? 2 : 1);
  const laneH = barsH / lanes;
  return { barsH, laneH, roomy: laneH >= rowH * 2 };
}

/**
 * Sombra encima de una fila del Calendario mientras se presupuesta otro auto
 * (primer toque hecho, falta el día de fin): deja a la vista solo la fila
 * elegida para no confundirse de auto. No intercepta clicks: tocar otra fila
 * sigue reiniciando la selección ahí. Siempre montada para que la sombra
 * aparezca con una transición corta. La fila tiene que ser `relative`.
 */
export function RowShade({ active }: { active: boolean }) {
  return (
    <div
      aria-hidden
      className={`pointer-events-none absolute inset-0 z-20 bg-black/35 transition-opacity duration-150 dark:bg-black/60 ${
        active ? "opacity-100" : "opacity-0"
      }`}
    />
  );
}

/**
 * Sombra sobre todas las columnas de día menos una (día resaltado con un
 * click en su encabezado). Va dentro del track (contenedor `relative` de
 * ancho `trackW`), con z-index por debajo de la etiqueta sticky del auto
 * (z-10): al scrollear, la etiqueta queda siempre legible encima.
 */
export function ColumnShade({
  index,
  colW,
  trackW,
  zClass = "z-[5]",
}: {
  index: number | null;
  colW: number;
  trackW: number;
  zClass?: string;
}) {
  if (index == null || index < 0) return null;
  const cls = `pointer-events-none absolute inset-y-0 ${zClass} bg-black/35 dark:bg-black/60`;
  const rightStart = (index + 1) * colW;
  return (
    <>
      {index > 0 ? <div aria-hidden className={cls} style={{ left: 0, width: index * colW }} /> : null}
      {rightStart < trackW ? <div aria-hidden className={cls} style={{ left: rightStart, width: trackW - rightStart }} /> : null}
    </>
  );
}

export function Row({
  row,
  columns,
  trackW,
  colW,
  rowH,
  activeKey,
  onEnter,
  onEnterNote,
  onMove,
  onLeave,
  quotePick,
  dimmed = false,
  focused = false,
  focusedDay = null,
  onLabelClick,
  onCellClick,
  onQuoteEnter,
  onQuoteClick,
  onBlockEnter,
  onBlockClick,
}: {
  row: CalendarRow;
  columns: CalendarColumn[];
  trackW: number;
  colW: number;
  rowH: number;
  activeKey: string | null;
  onEnter: (bar: CalendarBar, e: React.MouseEvent) => void;
  onEnterNote: (title: string, notes: CalendarNote[], e: React.MouseEvent) => void;
  onMove: (e: React.MouseEvent) => void;
  onLeave: () => void;
  /** Día de inicio elegido para un presupuesto en esta fila, mientras se
   *  espera el segundo toque (día de fin) — `null` si no hay selección acá. */
  quotePick: number | null;
  /** Sombra encima de la fila: hay otro auto elegido para presupuestar. */
  dimmed?: boolean;
  /** Auto resaltado con un click en su etiqueta (el resto, con sombra). */
  focused?: boolean;
  /** Día resaltado con un click en su encabezado (el resto de las columnas, con sombra). */
  focusedDay?: number | null;
  onLabelClick: (vehicleId: string) => void;
  onCellClick: (vehicleId: string, dayIndex: number) => void;
  onQuoteEnter: (quote: CalendarQuoteBar, e: React.MouseEvent) => void;
  onQuoteClick: (quote: CalendarQuoteBar) => void;
  onBlockEnter: (block: CalendarBlockBar, e: React.MouseEvent) => void;
  onBlockClick: (block: CalendarBlockBar) => void;
}) {
  const hasNotes = row.activeNotes.length > 0;
  // Un carril por cada barra que se superpone en fechas (assignLanes en
  // src/lib/calendar.ts), y como mínimo el doble de alto si hay un alquiler
  // de 1 solo día (tier "compact") — sin multiplicar las dos cosas, ver
  // `rowLayout`. Nunca toca el ancho de columna (compartido por las 90).
  const { barsH, laneH: barRowH, roomy } = rowLayout(
    row.laneCount,
    rowHasCompactBar(row.bars, colW),
    rowH,
  );
  // Franja aparte para los presupuestos (borradores) — solo ocupa espacio si
  // hay alguno para este auto en la ventana visible.
  const quotesH = row.quotes.length > 0 ? QUOTE_TRACK_H * row.quoteLaneCount : 0;
  const totalH = barsH + quotesH;
  return (
    <div className="relative flex border-b border-foreground/20 last:border-0">
      <RowShade active={dimmed} />
      {/* Etiqueta del auto (fija a la izquierda). Un click resalta solo este
          auto (las demás filas quedan con sombra, ver `focused`); otro click
          lo suelta. El link a la ficha aparece mientras está resaltado.
          Si el auto tiene un apodo cargado, es lo principal y alcanza (sin
          patente/modelo de secundario, para no duplicar la referencia en un
          espacio chico) — el precio va debajo. Sin apodo, la patente es lo
          principal y el modelo el secundario, como antes. Las filas sin
          unidad (plate null) no tienen perfil. */}
      {row.plate ? (
        <div
          role="button"
          tabIndex={0}
          aria-pressed={focused}
          title={focused ? "Mostrar todos los autos" : "Resaltar solo este auto"}
          onClick={(e) => {
            e.stopPropagation();
            onLabelClick(row.id);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" || e.key === " ") {
              e.preventDefault();
              onLabelClick(row.id);
            }
          }}
          // Fondo siempre opaco (también en hover): la etiqueta es sticky y
          // las barras pasan por debajo al scrollear — un `bg-foreground/5`
          // (semitransparente) las dejaba ver a través.
          className={`sticky left-0 z-10 relative flex shrink-0 cursor-pointer flex-col justify-center border-r border-foreground/10 px-2 transition-colors hover:bg-[color-mix(in_srgb,var(--foreground)_5%,var(--background))] sm:px-3 ${
            focused ? "bg-[color-mix(in_srgb,var(--foreground)_8%,var(--background))]" : "bg-background"
          } ${LABEL_W_CLASS}`}
          style={{ height: totalH }}
        >
          {hasNotes && (
            <span
              onMouseEnter={(e) => onEnterNote(row.name ?? row.plate!, row.activeNotes, e)}
              onMouseMove={onMove}
              onMouseLeave={onLeave}
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                onEnterNote(row.name ?? row.plate!, row.activeNotes, e);
              }}
              className="absolute -right-1.5 -top-1.5 z-20 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold leading-none text-white shadow-sm"
              title={`${row.activeNotes.length} nota(s) sin resolver`}
            >
              {row.activeNotes.length}
            </span>
          )}
          {/* Mobile: apodo si tiene, si no los últimos 3 de la patente (columna
              angosta). Desktop (sm+): apodo o patente completa + secundario. */}
          <span className="truncate text-sm font-semibold leading-tight sm:hidden">
            {row.name ?? row.plate.slice(-3)}
          </span>
          {row.name ? null : (
            <span className="truncate text-[10px] leading-tight text-foreground/50 sm:hidden">
              {row.model}
            </span>
          )}
          <span className="hidden truncate text-sm font-semibold leading-tight sm:block">
            {row.name ?? row.plate}
          </span>
          {row.name ? null : (
            <span className="hidden truncate text-[11px] text-foreground/45 sm:block">
              {row.label}
            </span>
          )}
          {row.dailyRate != null ? (
            <span className="hidden truncate text-[11px] font-medium text-foreground/60 sm:block">
              {formatArs(row.dailyRate)}/día
            </span>
          ) : null}
          {row.ownerName ? (
            <span className="hidden truncate text-[11px] text-foreground/45 sm:block">Titular: {row.ownerName}</span>
          ) : null}
          {focused && (
            <IntentLink
              href={`/vehicles/${row.id}`}
              onClick={(e) => e.stopPropagation()}
              className="mt-0.5 truncate text-[10px] font-medium text-blue-600 hover:underline sm:text-[11px] dark:text-blue-400"
            >
              Ver ficha →
            </IntentLink>
          )}
        </div>
      ) : (
        <div
          className={`sticky left-0 z-10 flex shrink-0 flex-col justify-center border-r border-foreground/10 bg-background px-3 ${LABEL_W_CLASS}`}
          style={{ height: totalH }}
        >
          <span className="truncate text-sm font-medium leading-tight">{row.label}</span>
        </div>
      )}

      {/* Track de días (rosa claro si el auto está fuera de servicio) */}
      <div
        className={`relative ${row.outOfService ? "bg-blue-600/10" : ""}`}
        style={{ width: trackW, height: totalH }}
      >
        {/* Líneas de grilla / resaltados por columna. Temporada con aumento
            (ver leyenda) se remarca aparte, encima del resto — es la que más
            importa detectar de un vistazo bajando por las filas. También son
            el área clickeable para elegir el rango de un presupuesto nuevo
            (dos toques: día de inicio, día de fin) — ver `onCellClick` en
            CalendarGrid. Un click sobre un día ya cubierto por una barra cae
            sobre esa barra (que está encima en el DOM), no acá: limitación
            conocida, alcanza con elegir el margen libre del día. */}
        {columns.map((c, i) => (
          <div
            key={c.key}
            onClick={(e) => {
              e.stopPropagation();
              onCellClick(row.id, i);
            }}
            title={c.special ? c.special.label : undefined}
            className={`absolute top-0 h-full cursor-pointer border-r border-foreground/5 ${
              quotePick === i
                ? "bg-orange-500/30 ring-2 ring-inset ring-orange-500"
                : c.special
                  ? "bg-yellow-400/20"
                  : c.seasons.length > 0
                    ? "bg-purple-500/[0.08]"
                    : c.isToday
                      ? "bg-blue-500/[0.14]"
                      : c.isWeekend
                        ? "bg-foreground/[0.03]"
                        : ""
            }`}
            style={{ left: i * colW, width: colW }}
          />
        ))}
        {/* Barras de alquiler: el horario de retiro va en el borde
            izquierdo, el de devolución en el derecho — cada uno con su
            código de lugar pegado (OFI/AER/HOT/OTR, más importante que el
            nombre del cliente para ver de un vistazo dónde hay que estar) —
            y el cliente centrado entre los dos cuando entra. Con poco ancho
            (ej. un alquiler de 1 solo día) el nombre se saca y, si hace
            falta, los horarios se apilan — ver `barContentTier`. */}
        {row.bars.map((bar) => {
          const isActive = activeKey === `bar:${bar.rentalId}`;
          const barWidth = bar.span * colW - 4;
          const tier = barContentTier(barWidth);
          return (
          <IntentLink
            key={bar.rentalId}
            href={`/rentals/${bar.rentalId}`}
            onMouseEnter={(e) => onEnter(bar, e)}
            onMouseMove={onMove}
            onMouseLeave={onLeave}
            onClick={(e) => {
              // Touch: el primer toque muestra el tooltip en vez de navegar;
              // recién un segundo toque sobre la misma barra (ya activa) navega.
              if (isActive) return;
              e.preventDefault();
              e.stopPropagation();
              onEnter(bar, e);
            }}
            className={`absolute overflow-hidden rounded-md text-left text-[11px] font-medium shadow-sm transition-shadow hover:ring-2 ${
              tier === "compact" ? "flex flex-col items-center justify-center gap-0 px-0.5" : "flex items-center gap-1 px-1.5"
            } ${barClasses(bar)} ${paymentBorderClasses(bar)}`}
            style={{
              left: bar.startIndex * colW + 2,
              width: barWidth,
              top: bar.lane * barRowH + 6,
              height: barRowH - 12,
            }}
          >
            {bar.activeNotes.length > 0 && (
              <span
                onMouseEnter={(e) => {
                  e.stopPropagation();
                  onEnterNote(bar.clientName, bar.activeNotes, e);
                }}
                onMouseMove={(e) => {
                  e.stopPropagation();
                  onMove(e);
                }}
                onMouseLeave={(e) => {
                  e.stopPropagation();
                  onEnter(bar, e);
                }}
                onClick={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  onEnterNote(bar.clientName, bar.activeNotes, e);
                }}
                className="absolute -right-1 -top-1 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-[9px] font-bold leading-none text-white shadow-sm"
                title={`${bar.activeNotes.length} nota(s) sin resolver`}
              >
                {bar.activeNotes.length}
              </span>
            )}
            {tier === "full" ? (
              <>
                <span className="shrink-0 tabular-nums text-[10px] font-normal opacity-90">
                  {formatTime(bar.startAt)}
                  {bar.pickupPlaceCode && <> {bar.pickupPlaceCode}</>}
                </span>
                <span className="flex min-w-0 flex-1 items-center justify-center gap-1 overflow-hidden">
                  {bar.verified && <VerifiedBadge />}
                  <span className="truncate">{bar.clientName}</span>
                </span>
                <span className="shrink-0 tabular-nums text-[10px] font-normal opacity-90">
                  {formatTime(bar.endAt)}
                  {bar.returnPlaceCode && <> {bar.returnPlaceCode}</>}
                </span>
              </>
            ) : tier === "times" ? (
              <span className="flex w-full items-center justify-between tabular-nums text-[10px] font-normal opacity-90">
                <span>
                  {formatTime(bar.startAt)}
                  {bar.pickupPlaceCode && <> {bar.pickupPlaceCode}</>}
                </span>
                <span>
                  {formatTime(bar.endAt)}
                  {bar.returnPlaceCode && <> {bar.returnPlaceCode}</>}
                </span>
              </span>
            ) : (
              // Carril doble (`roomy`): fuente más legible, cada punta puede
              // partirse en 2 líneas. Carril normal (fila con 2+ alquileres
              // solapados): una línea apretada por punta.
              <span
                className={`flex w-full flex-col items-center tabular-nums font-normal opacity-90 ${
                  roomy ? "gap-0.5 text-[11px]" : "gap-0.5 whitespace-nowrap text-[8.5px] leading-none tracking-tighter"
                }`}
              >
                <span>
                  {formatTime(bar.startAt)}
                  {bar.pickupPlaceCode && <> {bar.pickupPlaceCode}</>}
                </span>
                <span>
                  {formatTime(bar.endAt)}
                  {bar.returnPlaceCode && <> {bar.returnPlaceCode}</>}
                </span>
              </span>
            )}
          </IntentLink>
          );
        })}

        {/* Bloqueos del auto (v198): en los carriles de las reservas, gris
            rayado. Botón: el primer toque muestra el tooltip, el segundo abre
            el bloqueo (fechas, motivo, liberar). */}
        {row.blocks.map((b) => {
          const isBlockActive = activeKey === `block:${b.blockId}`;
          const failed = b.webStatus === "failed";
          return (
            <button
              key={b.blockId}
              type="button"
              onMouseEnter={(e) => onBlockEnter(b, e)}
              onMouseMove={onMove}
              onMouseLeave={onLeave}
              onClick={(e) => {
                e.stopPropagation();
                if (!isBlockActive) {
                  onBlockEnter(b, e);
                  return;
                }
                onBlockClick(b);
              }}
              className={`absolute flex items-center gap-1 overflow-hidden rounded-md px-1.5 text-left text-[11px] font-medium text-white shadow-sm transition-shadow hover:ring-2 hover:ring-slate-300 bg-[repeating-linear-gradient(135deg,rgb(71_85_105)_0_6px,rgb(100_116_139)_6px_12px)] ${
                failed ? "ring-2 ring-red-500" : ""
              }`}
              style={{
                left: b.startIndex * colW + 2,
                width: b.span * colW - 4,
                top: b.lane * barRowH + 6,
                height: barRowH - 12,
              }}
            >
              <span aria-hidden className="shrink-0">
                🔒
              </span>
              <span className="truncate">{b.reason}</span>
            </button>
          );
        })}

        {/* Presupuestos (borradores) — carril propio, debajo de las barras
            reales. Botón, no Link: no navega, abre el detalle. */}
        {row.quotes.map((q) => {
          const isQuoteActive = activeKey === `quote:${q.quoteId}`;
          return (
            <button
              key={q.quoteId}
              type="button"
              onMouseEnter={(e) => onQuoteEnter(q, e)}
              onMouseMove={onMove}
              onMouseLeave={onLeave}
              onClick={(e) => {
                e.stopPropagation();
                // Touch: el primer toque muestra el tooltip; recién un
                // segundo toque (ya activa) abre el detalle — mismo patrón
                // que las barras de alquiler real.
                if (!isQuoteActive) {
                  onQuoteEnter(q, e);
                  return;
                }
                onQuoteClick(q);
              }}
              className={`absolute overflow-hidden rounded px-1 text-left text-[10px] font-medium shadow-sm transition-shadow hover:ring-2 hover:ring-orange-300 ${quoteBarClasses(q.link)}`}
              style={{
                left: q.startIndex * colW + 2,
                width: q.span * colW - 4,
                top: barsH + q.lane * QUOTE_TRACK_H + 1,
                height: QUOTE_TRACK_H - 2,
              }}
            >
              <span className="truncate">
                {bookingLinkBarLabel(q.link)
                  ? `${bookingLinkBarLabel(q.link)}${q.clientName ? ` · ${q.clientName}` : ""}`
                  : (q.clientName ?? "Presupuesto")}
              </span>
            </button>
          );
        })}
        <ColumnShade index={focusedDay} colW={colW} trackW={trackW} />
      </div>
    </div>
  );
}
