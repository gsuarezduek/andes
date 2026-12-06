"use client";

import { useState } from "react";

type Day = { day: string; count: number };

const WEEKDAY = new Intl.DateTimeFormat("es-AR", { weekday: "short", timeZone: "UTC" });
const short = (key: string) => key.slice(5).split("-").reverse().join("/");
const long = (key: string) => `${WEEKDAY.format(new Date(`${key}T00:00:00Z`))} ${short(key)}`;

/** Techo redondo y par del eje, para que la línea del medio también sea un entero. */
function niceMax(value: number): number {
  const steps = [2, 4, 10, 20, 40, 60, 100, 200, 400, 600, 1000];
  return steps.find((s) => s >= value) ?? Math.ceil(value / 1000) * 1000;
}

/** Barras por día, una sola serie. El valor exacto sale al pasar el mouse, tocar o con el teclado. */
export function DailyBars({ data, unit }: { data: Day[]; unit: string }) {
  const [active, setActive] = useState<number | null>(null);
  const max = niceMax(Math.max(...data.map((d) => d.count)));
  const current = active != null ? data[active] : null;
  // Con meses de días, el espacio entre barras ya no entra en un celular.
  const dense = data.length > 60;
  return (
    <div>
      <p className="h-6 text-sm" aria-live="polite">
        {current ? (
          <>
            <span className="font-semibold">{current.count}</span>{" "}
            <span className="text-foreground/60">
              {unit} · {long(current.day)}
            </span>
          </>
        ) : null}
      </p>
      <div className="flex gap-2">
        <div className="relative w-7 shrink-0 text-right text-xs tabular-nums text-foreground/50">
          {[max, max / 2, 0].map((tick, i) => (
            <span key={tick} className="absolute right-0 -translate-y-1/2" style={{ top: `${i * 50}%` }}>
              {tick}
            </span>
          ))}
        </div>
        <div className="relative h-44 min-w-0 flex-1" onPointerLeave={() => setActive(null)}>
          {[0, 50, 100].map((top) => (
            <div key={top} className="absolute inset-x-0 h-px bg-foreground/10" style={{ top: `${top}%` }} aria-hidden />
          ))}
          <div className="relative flex h-full">
            {data.map((d, i) => (
              <button
                key={d.day}
                type="button"
                aria-label={`${long(d.day)}: ${d.count} ${unit}`}
                onPointerEnter={() => setActive(i)}
                onFocus={() => setActive(i)}
                onBlur={() => setActive(null)}
                onClick={() => setActive(i)}
                className={`flex h-full min-w-0 flex-1 cursor-default items-end justify-center ${dense ? "" : "px-px"}`}
              >
                <span
                  className={`w-full max-w-6 rounded-t ${active != null && active !== i ? "opacity-50" : ""}`}
                  style={{ height: `${(d.count / max) * 100}%`, background: "var(--chart-cat-1)" }}
                />
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="ml-9 mt-2 flex justify-between text-xs text-foreground/50">
        <span>{short(data[0].day)}</span>
        <span>{short(data[Math.floor((data.length - 1) / 2)].day)}</span>
        <span>{short(data.at(-1)!.day)}</span>
      </div>
      <details className="mt-3 text-sm">
        <summary className="cursor-pointer text-foreground/60">Ver como tabla</summary>
        <table className="mt-2 tabular-nums">
          <thead className="text-left text-foreground/60">
            <tr>
              <th className="pr-6 font-medium">Día</th>
              <th className="text-right font-medium">Chats</th>
            </tr>
          </thead>
          <tbody>
            {data.toReversed().map((d) => (
              <tr key={d.day}>
                <td className="pr-6">{long(d.day)}</td>
                <td className="text-right">{d.count}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
