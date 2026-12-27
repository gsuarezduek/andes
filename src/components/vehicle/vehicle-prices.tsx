import Link from "next/link";
import { SubsectionTitle } from "@/components/ui/subsection-title";
import { CATEGORY_SWATCH } from "@/app/(app)/rates/prices/category-style";
import { formatArs } from "@/lib/contract";
import { CATEGORY_LABELS } from "@/lib/usd-pricing/core";
import type { VehiclePricesNotice, VehiclePricesView } from "@/lib/usd-pricing/vehicle-prices";

const NOTICES: Record<VehiclePricesNotice, string> = {
  none: "Este modelo no tiene los precios en USD cargados: la web cobra el precio de 1 día que ya tenía.",
  incomplete: "Falta cargar alguno de los cuatro precios: hasta completarlos no se publican en la web.",
  notPublished: "Estos precios todavía no se publicaron: la web cobra el precio de hoy que figura arriba.",
  changed: "Hay cambios en Tarifas sin publicar. Acá se ven los precios que cobra la web.",
  unfinished: "La última publicación en la web no terminó: por ahora puede estar cobrando otro precio.",
};

function usd(n: number): string {
  return `US$ ${n.toLocaleString("es-AR")}`;
}

/** Los precios del modelo en la ficha del auto (v292). Solo lectura: se cambian en Tarifas. */
export function VehiclePrices({ prices, wpCarId }: { prices: VehiclePricesView | null; wpCarId: number | null }) {
  return (
    <section className="flex flex-col gap-2">
      <SubsectionTitle
        help={
          <>
            <span>Lo que cobra la web por 1 día de este modelo, sin descuentos por cantidad de días ni medio de pago.</span>
            <span>Los precios se cargan en dólares en Tarifas y pasan a pesos con el dólar de la última publicación.</span>
            <span>«Especial» son los fines de semana largos.</span>
          </>
        }
      >
        Precios por día
      </SubsectionTitle>
      <div className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
        {prices == null ? (
          <p className="text-sm text-foreground/60">Este auto no está vinculado a un modelo de la web, así que no tiene precio.</p>
        ) : (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <span className="text-sm text-foreground/60">Precio de hoy</span>
              <span className="text-right">
                <span className="text-lg font-semibold tabular-nums">
                  {prices.today != null ? formatArs(prices.today) : "Sin precio"}
                </span>
                {prices.todayCategory && prices.todayUsd != null && (
                  <span className="text-sm text-foreground/60">
                    {" "}
                    · {CATEGORY_LABELS[prices.todayCategory]} · {usd(prices.todayUsd)}
                  </span>
                )}
              </span>
            </div>

            {prices.notice !== "none" && (
              <dl className="grid grid-cols-2 gap-2">
                {prices.prices.map((p) => (
                  <div
                    key={p.category}
                    className={`flex flex-col gap-0.5 rounded-lg border px-3 py-2 ${
                      p.category === prices.todayCategory ? "border-foreground/40" : "border-foreground/10"
                    }`}
                  >
                    <dt className="flex items-center gap-1.5 text-xs font-medium text-foreground/70">
                      <span className={`inline-block size-2.5 rounded-sm ${CATEGORY_SWATCH[p.category]}`} aria-hidden />
                      {CATEGORY_LABELS[p.category]}
                    </dt>
                    <dd className="font-semibold tabular-nums">{p.usd != null ? usd(p.usd) : "—"}</dd>
                    {p.ars != null && <dd className="text-xs tabular-nums text-foreground/55">{formatArs(p.ars)}</dd>}
                  </div>
                ))}
              </dl>
            )}

            {prices.notice && (
              <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
                {prices.notice === "none" && prices.today == null
                  ? "Este modelo todavía no tiene precios cargados."
                  : NOTICES[prices.notice]}
              </p>
            )}

            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-xs text-foreground/55">
              <span>{prices.rate != null && prices.notice !== "none" ? `Dólar ${formatArs(prices.rate)}` : ""}</span>
              <Link
                href={`/rates/prices#model-${wpCarId}`}
                className="py-1 text-sm font-medium text-blue-600 hover:underline dark:text-blue-400"
              >
                Cambiar en Tarifas →
              </Link>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
