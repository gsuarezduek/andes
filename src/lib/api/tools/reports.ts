import "server-only";
import { z } from "zod";
import { getReports, reportPeriodLabel, resolveReportPeriod, type ReportPeriod } from "@/lib/reports";
import { formatDateInput } from "@/lib/datetime";
import { defineTool } from "@/lib/api/tool-kit";

/**
 * Reportes para agentes (v166): los mismos números que la pantalla Reportes
 * (`getReports`, cacheado 60 s), con los dólares ya pasados a pesos al valor
 * de referencia de cada fecha.
 */

const PERIODS = {
  current_month: { kind: "month", which: "current" },
  previous_month: { kind: "month", which: "previous" },
  last_3_months: { kind: "months", months: 3 },
  last_6_months: { kind: "months", months: 6 },
  last_12_months: { kind: "months", months: 12 },
  last_24_months: { kind: "months", months: 24 },
} as const satisfies Record<string, ReportPeriod>;

const getReportSummary = defineTool({
  name: "get_report_summary",
  title: "Resumen de Reportes",
  description:
    "Los números de la pantalla Reportes para un período: ingresos, egresos y neto de Caja (en pesos, los dólares convertidos al valor de referencia de cada fecha; el neto incluye arqueos y rendimientos de fondos), costo de mantenimiento, egresos por categoría, ocupación de la flota, ticket promedio, extras liquidados en devoluciones, reservas y cancelaciones, autos de terceros, la serie por mes y el resultado por auto. Los meses en curso llegan hasta hoy.",
  input: z.object({
    period: z.enum(Object.keys(PERIODS) as [keyof typeof PERIODS, ...(keyof typeof PERIODS)[]]).default("current_month"),
    include_vehicles: z.boolean().default(true).describe("Incluir el resultado por auto"),
  }),
  async run(args, actor) {
    const period: ReportPeriod = PERIODS[args.period];
    const now = new Date();
    const range = resolveReportPeriod(period, now);
    const r = await getReports(period, actor.canSeeFinanceOnly);
    return {
      period: {
        key: args.period,
        label: reportPeriodLabel(period, now),
        from: formatDateInput(range.start),
        // `end` es exclusivo: el último día incluido es el anterior (o hoy, en un período en curso).
        to: formatDateInput(new Date(range.end.getTime() - 1)),
      },
      currency: "ars",
      cash: {
        income: r.kpis.incomeTotal,
        expense: r.kpis.expenseTotal,
        net: r.kpis.netTotal,
        income_own_accounts: r.cashByOwnership.incomeOwn,
        income_third_party_accounts: r.cashByOwnership.incomeThirdParty,
        income_unclassified: r.cashByOwnership.incomeUnclassified,
        expense_via_current_accounts: r.cashByOwnership.expenseViaCurrentAccounts,
        reconciliation: r.reconciliation,
        fund_yields: r.fundYields,
        usd_movements_not_converted: r.usdUnconverted,
      },
      maintenance_cost: r.kpis.costTotal,
      expenses_by_category: r.expensesByCategory.map((c) => ({ name: c.name, total: c.total, percent: c.percent })),
      finished_rentals: r.kpis.finished,
      revenue: {
        per_rented_day: r.revenue.perRentedDay,
        average_ticket: r.revenue.averageTicket,
        average_days: r.revenue.averageDays,
      },
      extras: {
        total: r.extras.total,
        km: r.extras.km,
        fuel: r.extras.fuel,
        damages: r.extras.damages,
        per_rental: r.extras.perRental,
        percent_of_income: r.extras.percentOfIncome,
      },
      occupancy: {
        percent: r.occupancy.percent,
        rented_days: r.occupancy.rentedDays,
        available_days: r.occupancy.availableDays,
        fleet_units: r.occupancy.fleetUnits,
        active_fleet_units: r.occupancy.activeFleetUnits,
        by_month: r.occupancy.byMonth,
      },
      bookings: {
        total: r.bookings.total,
        cancelled: r.bookings.cancelled,
        cancellation_percent: r.bookings.cancellationPercent,
        pending_confirmation_today: r.bookings.pendingConfirmation,
        lead_time: r.bookings.leadTime,
      },
      third_party: {
        units: r.thirdParty.units,
        active_units: r.thirdParty.activeUnits,
        rented_days: r.thirdParty.rentedDays,
        finished: r.thirdParty.finished,
        income: r.thirdParty.income,
      },
      by_month: r.byMonth.map((m) => ({
        month: m.month,
        finished_rentals: m.rentals,
        km: m.km,
        income: m.income,
        extras: m.extrasTotal,
      })),
      vehicles: args.include_vehicles
        ? r.vehicles.map((v) => ({
            id: v.id,
            label: v.label,
            plate: v.plate,
            rentals: v.rentals,
            days: v.days,
            income: v.income,
            cost: v.cost,
            net: v.net,
            occupancy_percent: v.occupancyPercent,
            income_per_day: v.incomePerDay,
            archived: v.archived,
          }))
        : null,
    };
  },
});

export const REPORT_TOOLS = [getReportSummary];
