"use client";

import { useMemo, useState } from "react";
import { Modal } from "@/components/ui/modal";
import { APP_TIME_ZONE, mendozaWallTimeToUtc } from "@/lib/datetime";
import { formatArs } from "@/lib/contract";
import { seasonsForDay, type SeasonRateRow } from "@/lib/season-days";
import type { LongRentalTier } from "@/lib/long-rental-discount";
import { dayPrice, rateRows, seasonPercentFor, type RateModel, type RatesInput } from "@/lib/web-rates";

const DAY_MS = 24 * 60 * 60 * 1000;
const weekday = new Intl.DateTimeFormat("es-AR", { timeZone: APP_TIME_ZONE, weekday: "short" });
const dayMonth = new Intl.DateTimeFormat("es-AR", { timeZone: APP_TIME_ZONE, day: "2-digit", month: "2-digit" });
const longDate = new Intl.DateTimeFormat("es-AR", {
  timeZone: APP_TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
});
const plain = (n: number | null) => (n == null ? "—" : n.toLocaleString("es-AR", { maximumFractionDigits: 0 }));

function percentLabel(p: number): string {
  return `${p > 0 ? "+" : ""}${p.toLocaleString("es-AR")} %`;
}

/** Grilla modelos × días de Vehículos → Tarifas (v220). */
export function RatesGrid({
  models,
  seasonRows,
  longRentalTiers,
  paymentDiscounts,
  hasWebTable,
  startKey,
  days,
  nowIso,
}: {
  models: RateModel[];
  seasonRows: SeasonRateRow[];
  longRentalTiers: LongRentalTier[];
  paymentDiscounts: { name: string; percent: number }[];
  hasWebTable: boolean;
  startKey: string;
  days: number;
  nowIso: string;
}) {
  const [picked, setPicked] = useState<{ model: RateModel; day: Date } | null>(null);
  const input: RatesInput = useMemo(
    () => ({ seasonRows, longRentalTiers, now: new Date(nowIso) }),
    [seasonRows, longRentalTiers, nowIso],
  );
  const columns = useMemo(() => {
    const start = mendozaWallTimeToUtc(`${startKey}T00:00`).getTime();
    return Array.from({ length: days }, (_, i) => {
      const day = new Date(start + i * DAY_MS);
      const seasons = seasonsForDay(seasonRows, day);
      const top = seasons.reduce<number | null>((acc, s) => (acc == null || s.diffPercent > acc ? s.diffPercent : acc), null);
      return { day, top };
    });
  }, [startKey, days, seasonRows]);

  return (
    <>
      <div className="overflow-x-auto rounded-xl border border-foreground/10">
        <table className="border-separate border-spacing-0 text-xs">
          <thead>
            <tr>
              <th className="sticky left-0 z-10 min-w-28 border-b border-foreground/10 bg-background px-2 py-1.5 text-left font-semibold">
                Modelo
              </th>
              {columns.map((c) => (
                <th
                  key={c.day.toISOString()}
                  className={`min-w-16 border-b border-l border-foreground/10 px-1 py-1 text-center font-medium ${
                    c.top != null ? "bg-amber-500/10 text-amber-800 dark:text-amber-300" : ""
                  }`}
                >
                  <span className="block capitalize text-foreground/60">{weekday.format(c.day).replace(".", "")}</span>
                  <span className="block">{dayMonth.format(c.day)}</span>
                  {c.top != null && <span className="block text-[10px] font-semibold">{percentLabel(c.top)}</span>}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {models.map((m) => (
              <tr key={m.wpCarId}>
                <th
                  scope="row"
                  className="sticky left-0 z-10 max-w-36 border-b border-foreground/10 bg-background px-2 py-1.5 text-left font-medium"
                >
                  <span className="line-clamp-2">{m.name}</span>
                  <span className="block font-normal text-foreground/50">
                    {m.units} {m.units === 1 ? "unidad" : "unidades"}
                    {m.isTruck ? " · camioneta" : ""}
                  </span>
                </th>
                {columns.map((c) => {
                  const price = dayPrice(m, c.day, input);
                  const season = seasonPercentFor(m, c.day, input);
                  return (
                    <td
                      key={c.day.toISOString()}
                      className={`border-b border-l border-foreground/10 p-0 ${season != null ? "bg-amber-500/10" : ""}`}
                    >
                      <button
                        type="button"
                        disabled={price == null}
                        onClick={() => setPicked({ model: m, day: c.day })}
                        title={season != null ? `Temporada ${percentLabel(season)}` : undefined}
                        className={`block w-full px-1 py-2 text-center tabular-nums hover:bg-foreground/5 disabled:cursor-default disabled:text-foreground/30 ${
                          season != null ? "font-semibold text-amber-900 dark:text-amber-200" : ""
                        }`}
                      >
                        {plain(price)}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal
        open={picked != null}
        onClose={() => setPicked(null)}
        title={picked ? picked.model.name : undefined}
        className="max-w-md"
      >
        {picked && (
          <RateDetail model={picked.model} day={picked.day} input={input} paymentDiscounts={paymentDiscounts} hasWebTable={hasWebTable} />
        )}
      </Modal>
    </>
  );
}

function RateDetail({
  model,
  day,
  input,
  paymentDiscounts,
  hasWebTable,
}: {
  model: RateModel;
  day: Date;
  input: RatesInput;
  paymentDiscounts: { name: string; percent: number }[];
  hasWebTable: boolean;
}) {
  const rows = rateRows(model, day, input);
  const anyDiffers = rows.some((r) => r.differs);
  const usesWeb = model.webRates.length > 0;
  return (
    <div className="flex flex-col gap-3 text-sm">
      <p className="text-foreground/70">
        Retirando el <span className="font-medium text-foreground">{longDate.format(day)}</span>.{" "}
        {usesWeb
          ? "Totales de la web, con las temporadas de esos días."
          : hasWebTable
            ? "La web no tiene tabla por días para este modelo: son los totales que calcula Andes."
            : "Totales que calcula Andes (1 día × días − alquiler largo)."}
      </p>
      {paymentDiscounts.length > 0 && (
        <p className="text-xs text-foreground/60">
          En la web, sobre el total:{" "}
          {paymentDiscounts.map((d) => `${d.name} −${d.percent.toLocaleString("es-AR")} %`).join(" · ")}.
        </p>
      )}
      <div className="max-h-[60vh] overflow-y-auto rounded-lg border border-foreground/10">
        <table className="w-full text-sm">
          <thead className="sticky top-0 bg-background text-xs text-foreground/60">
            <tr>
              <th className="px-3 py-1.5 text-left font-medium">Días</th>
              <th className="px-3 py-1.5 text-right font-medium">Total</th>
              <th className="px-3 py-1.5 text-right font-medium">Por día</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-foreground/10">
            {rows.map((r) => (
              <tr key={r.days}>
                <td className="px-3 py-1.5 tabular-nums">{r.days}</td>
                <td className="px-3 py-1.5 text-right tabular-nums">
                  <span className="font-semibold">{formatArs(r.total)}</span>
                  {r.differs && (
                    <span className="block text-xs text-amber-700 dark:text-amber-400">Andes: {formatArs(r.andes)}</span>
                  )}
                </td>
                <td className="px-3 py-1.5 text-right tabular-nums text-foreground/70">{formatArs(r.perDay)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {anyDiffers && (
        <p className="text-xs text-amber-700 dark:text-amber-400">
          En amarillo, lo que cotizan el bot y los presupuestos de Andes cuando no coincide con la web.
        </p>
      )}
    </div>
  );
}
