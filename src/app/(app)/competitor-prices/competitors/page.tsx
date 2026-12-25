import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import { requireUser } from "@/lib/auth-helpers";
import { prisma } from "@/lib/prisma";
import { dateToKey } from "@/lib/rooms/dates";
import { ADAPTER_KEYS } from "@/lib/competitor-prices/adapters";
import { AUTOMATIC_PRICES_ENABLED, MANUAL_ADAPTER_KEY } from "@/lib/competitor-prices/manual";
import { ButtonLink } from "@/components/ui/button";
import { FleetTabs } from "@/components/rooms/fleet-tabs";
import { CompetitorPricesNav } from "../nav";
import { CompetitorHeader } from "./competitor-row";
import { canMove } from "@/lib/competitor-prices/ordering";
import { CompetitorCars, type CarView } from "./competitor-cars";
import { CompetitorStockouts, type StockoutView } from "./competitor-stockouts";
import { NewCompetitorForm } from "./new-competitor-form";

export const metadata: Metadata = { title: "Competidores — Precios de la competencia — Andes" };

// Historial visible por auto en el modal (el resto queda en la base).
const PRICE_HISTORY_LIMIT = 20;
// "Sin disponibilidad" listados por competidor (los más recientes).
const STOCKOUT_LIMIT = 20;

export default async function CompetitorsPage() {
  await requireUser();
  const [competitors, categories] = await Promise.all([
    prisma.competitor.findMany({
      orderBy: [{ active: "desc" }, { ordering: "asc" }, { name: "asc" }],
      include: {
        cars: {
          orderBy: { label: "asc" },
          include: {
            category: { select: { label: true } },
            prices: { orderBy: { quotedAt: "desc" }, take: PRICE_HISTORY_LIMIT },
          },
        },
        stockouts: {
          orderBy: { quotedAt: "desc" },
          take: STOCKOUT_LIMIT,
          include: { category: { select: { label: true } } },
        },
      },
    }),
    prisma.competitorCategory.findMany({ orderBy: { ordering: "asc" }, select: { id: true, label: true } }),
  ]);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <FleetTabs active="competitors" />
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Competidores</h1>
            <HelpTip>
              Cada rentadora con sus autos y su última cotización. Tocá un auto para cargar otra, ver el historial o corregirlo.
              Con ↑ ↓ elegís el orden de las columnas de la comparación y de las listas.
            </HelpTip>
          </div>
        </div>
        <ButtonLink href="/competitor-prices" variant="secondary" className="shrink-0">
          ← Comparación
        </ButtonLink>
      </div>

      <CompetitorPricesNav active="/competitor-prices/competitors" />

      {competitors.map((c, index) => {
        const cars: CarView[] = c.cars.map((car) => ({
          id: car.id,
          label: car.label,
          categoryId: car.categoryId,
          categoryLabel: car.category?.label ?? null,
          prices: car.prices.map((p) => ({
            id: p.id,
            dailyPrice: Number(p.dailyPrice),
            currency: p.currency,
            quotedAt: p.quotedAt,
            createdByName: p.createdByName,
            note: p.note,
            pickupDate: p.pickupDate ? dateToKey(p.pickupDate) : null,
            returnDate: p.returnDate ? dateToKey(p.returnDate) : null,
            days: p.days,
            totalPrice: p.totalPrice != null ? Number(p.totalPrice) : null,
            quoteUrl: p.quoteUrl,
            availability: p.availability,
            quotedModel: p.quotedModel,
            location: p.location,
          })),
        }));
        const stockouts: StockoutView[] = c.stockouts.map((so) => ({
          id: so.id,
          categoryLabel: so.category?.label ?? null,
          pickupDate: dateToKey(so.pickupDate),
          returnDate: dateToKey(so.returnDate),
          days: so.days,
          carLabel: so.carLabel,
          note: so.note,
          location: so.location,
          quoteUrl: so.quoteUrl,
          quotedAt: so.quotedAt,
          createdByName: so.createdByName,
        }));
        return (
          <section
            key={c.id}
            className={`overflow-hidden rounded-xl border border-foreground/10 ${c.active ? "" : "opacity-60"}`}
          >
            <CompetitorHeader
              canMove={canMove(competitors, index)}
              competitor={{
                id: c.id,
                name: c.name,
                url: c.url,
                active: c.active,
                adapterKey: !AUTOMATIC_PRICES_ENABLED || c.adapterKey === MANUAL_ADAPTER_KEY ? null : c.adapterKey,
                notes: c.notes,
              }}
            />
            <div className="border-t border-foreground/10">
              <CompetitorCars competitorId={c.id} cars={cars} categories={categories} />
              <CompetitorStockouts stockouts={stockouts} />
            </div>
          </section>
        );
      })}
      {competitors.length === 0 ? (
        <p className="rounded-xl border border-foreground/10 px-4 py-6 text-center text-sm text-foreground/50">
          Todavía no hay competidores cargados.
        </p>
      ) : null}

      <section className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-foreground/60">Agregar competidor</h2>
        <NewCompetitorForm
          manualKey={MANUAL_ADAPTER_KEY}
          adapterKeys={AUTOMATIC_PRICES_ENABLED ? ADAPTER_KEYS.filter((k) => k !== "mock") : []}
        />
      </section>
    </div>
  );
}
