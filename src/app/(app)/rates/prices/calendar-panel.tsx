"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { DateField } from "@/components/ui/fields";
import {
  CATEGORY_LABELS,
  DEFAULT_HIGH_MONTHS,
  MONTH_LABELS,
  PRICE_CATEGORIES,
  categoryForDay,
  groupSpecialRuns,
  type PricingCalendar,
} from "@/lib/usd-pricing/core";
import { addSpecialDaysAction, removeSpecialDaysAction, saveHighMonthsAction } from "./actions";
import { CATEGORY_SWATCH } from "./category-style";

type Props = {
  years: { year: number; highMonths: number[] }[];
  specialDays: { key: string; label: string | null }[];
  todayKey: string;
};

const WEEKDAYS = ["L", "M", "M", "J", "V", "S", "D"];

function shortDate(key: string): string {
  return `${key.slice(8, 10)}/${key.slice(5, 7)}`;
}

/** Calendario de precios de un año (v267): meses de alta y fines de semana largos. */
export function CalendarPanel({ years, specialDays, todayKey }: Props) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const thisYear = Number(todayKey.slice(0, 4));
  const configured = years.map((y) => y.year);
  const lastConfigured = configured.length > 0 ? Math.max(...configured) : thisYear - 1;
  const [year, setYear] = useState(() => (configured.includes(thisYear) ? thisYear : (configured[0] ?? thisYear)));
  const saved = years.find((y) => y.year === year)?.highMonths ?? null;
  const [draftMonths, setDraftMonths] = useState<{ year: number; months: number[] } | null>(null);
  const months = draftMonths?.year === year ? draftMonths.months : (saved ?? DEFAULT_HIGH_MONTHS);
  const monthsDirty = saved == null || [...months].sort((a, b) => a - b).join(",") !== [...saved].sort((a, b) => a - b).join(",");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [label, setLabel] = useState("");
  const [message, setMessage] = useState<{ tone: "ok" | "error"; text: string } | null>(null);

  const calendar: PricingCalendar = useMemo(() => {
    const map = new Map(years.map((y) => [y.year, y.highMonths]));
    map.set(year, months);
    return { highMonthsByYear: map, specialDays: new Set(specialDays.map((d) => d.key)) };
  }, [years, specialDays, year, months]);
  const labels = useMemo(() => new Map(specialDays.map((d) => [d.key, d.label])), [specialDays]);
  const runs = useMemo(
    () => groupSpecialRuns(specialDays).filter((r) => r.from.startsWith(`${year}-`) || r.to.startsWith(`${year}-`)),
    [specialDays, year],
  );

  function run(action: () => Promise<{ error?: string }>, ok: string, after?: () => void) {
    setMessage(null);
    start(async () => {
      const res = await action();
      if (res.error) setMessage({ tone: "error", text: res.error });
      else {
        setMessage({ tone: "ok", text: ok });
        after?.();
        router.refresh();
      }
    });
  }

  function toggleMonth(m: number) {
    setDraftMonths({ year, months: months.includes(m) ? months.filter((x) => x !== m) : [...months, m] });
  }

  const yearChoices = [...new Set([...configured, lastConfigured + 1])].sort((a, b) => a - b);

  return (
    <section className="flex flex-col gap-4 rounded-xl border border-foreground/10 p-4 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-semibold">Temporadas y fines de semana largos</h2>
        <div className="flex flex-wrap gap-1">
          {yearChoices.map((y) => (
            <button
              key={y}
              type="button"
              onClick={() => {
                setYear(y);
                setMessage(null);
              }}
              className={`rounded-md px-3 py-1.5 font-medium ${
                y === year ? "bg-foreground text-background" : "border border-foreground/15 hover:bg-foreground/5"
              }`}
            >
              {configured.includes(y) ? y : `+ ${y}`}
            </button>
          ))}
        </div>
      </div>

      {saved == null && (
        <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-2 text-amber-800 dark:text-amber-300">
          {year} todavía no tiene calendario. Revisá los meses de temporada alta (vienen los de siempre) y guardalos.
        </p>
      )}

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-foreground/70">Meses de temporada alta (tocá para cambiar)</span>
        <div className="grid grid-cols-6 gap-1.5 sm:grid-cols-12">
          {MONTH_LABELS.map((name, i) => {
            const m = i + 1;
            const high = months.includes(m);
            return (
              <button
                key={m}
                type="button"
                aria-pressed={high}
                onClick={() => toggleMonth(m)}
                className={`flex flex-col items-center rounded-lg border py-1.5 font-medium capitalize ${
                  high ? "border-amber-500/50 bg-amber-500/20" : "border-foreground/15"
                }`}
              >
                {name}
                <span className="text-[10px] font-normal text-foreground/60">{high ? "alta" : "baja"}</span>
              </button>
            );
          })}
        </div>
        {monthsDirty && (
          <div>
            <button
              type="button"
              disabled={pending}
              onClick={() =>
                run(() => saveHighMonthsAction(year, months), `Guardados los meses de ${year}.`, () => setDraftMonths(null))
              }
              className="rounded-lg bg-foreground px-4 py-2 font-semibold text-background disabled:opacity-50"
            >
              {pending ? "Guardando…" : saved == null ? `Crear el calendario de ${year}` : "Guardar los meses"}
            </button>
          </div>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-xs font-medium text-foreground/70">Fines de semana largos de {year}</span>
        {runs.length === 0 ? (
          <p className="text-foreground/60">No hay ninguno cargado.</p>
        ) : (
          <ul className="divide-y divide-foreground/10 rounded-lg border border-foreground/10">
            {runs.map((r) => (
              <li key={r.from} className="flex items-center justify-between gap-2 px-3 py-2">
                <span>
                  <span className="font-medium">{r.label ?? "Sin nombre"}</span>{" "}
                  <span className="tabular-nums text-foreground/70">
                    {r.from === r.to ? shortDate(r.from) : `${shortDate(r.from)} al ${shortDate(r.to)}`}
                  </span>
                  <span className="text-foreground/50">
                    {" "}
                    · {r.days} {r.days === 1 ? "día" : "días"}
                  </span>
                </span>
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run(() => removeSpecialDaysAction(r.from, r.to), `Sacado: ${r.label ?? "fin de semana largo"}.`)}
                  className="rounded-md px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-500/10 disabled:opacity-50 dark:text-red-400"
                >
                  Sacar
                </button>
              </li>
            ))}
          </ul>
        )}

        <form
          className="grid grid-cols-2 gap-2 sm:grid-cols-[1fr_1fr_1.4fr_auto] sm:items-end"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => addSpecialDaysAction(from, to || from, label), "Fin de semana largo agregado.", () => {
              setFrom("");
              setTo("");
              setLabel("");
            });
          }}
        >
          <DateField id="special-from" label="Desde" value={from} onChange={setFrom} />
          <DateField id="special-to" label="Hasta" value={to} onChange={setTo} hint="Vacío = un solo día" />
          <label className="col-span-2 flex flex-col gap-1.5 sm:col-span-1">
            <span className="text-sm font-medium text-foreground/80">Nombre</span>
            <input
              value={label}
              onChange={(e) => setLabel(e.target.value)}
              placeholder="Carnaval, Vendimia…"
              maxLength={60}
              className="h-11 w-full rounded-lg border border-foreground/15 bg-transparent px-3 text-base outline-none focus:border-foreground/40"
            />
          </label>
          <button
            type="submit"
            disabled={pending || from === ""}
            className="col-span-2 h-11 rounded-lg bg-foreground px-4 font-semibold text-background disabled:opacity-50 sm:col-span-1"
          >
            Agregar
          </button>
        </form>
      </div>

      {message && (
        <p className={message.tone === "ok" ? "text-emerald-700 dark:text-emerald-400" : "text-red-700 dark:text-red-400"}>
          {message.text}
        </p>
      )}

      <div className="flex flex-col gap-2">
        <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-foreground/70">
          {PRICE_CATEGORIES.map((c) => (
            <span key={c} className="flex items-center gap-1.5">
              <span className={`inline-block size-3 rounded-sm ${CATEGORY_SWATCH[c]}`} aria-hidden />
              {CATEGORY_LABELS[c]}
            </span>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {MONTH_LABELS.map((name, i) => (
            <MonthGrid key={name} year={year} month={i + 1} name={name} calendar={calendar} labels={labels} todayKey={todayKey} />
          ))}
        </div>
      </div>
    </section>
  );
}

function MonthGrid({
  year,
  month,
  name,
  calendar,
  labels,
  todayKey,
}: {
  year: number;
  month: number;
  name: string;
  calendar: PricingCalendar;
  labels: Map<string, string | null>;
  todayKey: string;
}) {
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  // Lunes primero: getUTCDay da 0 = domingo.
  const offset = (new Date(Date.UTC(year, month - 1, 1)).getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [
    ...Array.from({ length: offset }, () => null),
    ...Array.from({ length: daysInMonth }, (_, d) => `${year}-${String(month).padStart(2, "0")}-${String(d + 1).padStart(2, "0")}`),
  ];
  return (
    <div className="flex flex-col gap-1">
      <span className="text-xs font-semibold capitalize">{name}</span>
      <div className="grid grid-cols-7 gap-0.5 text-center text-[10px]">
        {WEEKDAYS.map((w, i) => (
          <span key={i} className="text-foreground/40">
            {w}
          </span>
        ))}
        {cells.map((key, i) => {
          if (!key) return <span key={i} />;
          const category = categoryForDay(key, calendar);
          const label = labels.get(key);
          return (
            <span
              key={key}
              title={category ? `${CATEGORY_LABELS[category]}${label ? ` · ${label}` : ""}` : "Sin calendario"}
              className={`rounded-sm py-0.5 tabular-nums ${category ? CATEGORY_SWATCH[category] : ""} ${
                key === todayKey ? "ring-1 ring-foreground" : ""
              } ${key < todayKey ? "opacity-40" : ""}`}
            >
              {Number(key.slice(8))}
            </span>
          );
        })}
      </div>
    </div>
  );
}
