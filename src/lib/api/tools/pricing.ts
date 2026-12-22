import "server-only";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { formatDateInput, mendozaWallTimeToUtc } from "@/lib/datetime";
import { dayPrice, type RatesInput } from "@/lib/web-rates";
import {
  CATEGORY_LABELS,
  addDaysKey,
  categoryForDay,
  coverageWarnings,
  groupSpecialRuns,
  priceWarnings,
  usdToArs,
  type CoverageWarning,
  type ModelUsdPrices,
  type PriceCategory,
} from "@/lib/usd-pricing/core";
import { getUsdPricingData, toCalendar } from "@/lib/usd-pricing/server";
import { publishedInputs } from "@/lib/usd-pricing/publish";
import {
  getPricingPublishState,
  planFor,
  requestPricingPublish,
  runPricingPublish,
  syncWebFx,
} from "@/lib/usd-pricing/publish-server";
import {
  editAddSpecialDays,
  editAutoFx,
  editHighMonths,
  editManualFx,
  editModelPrices,
  editRemoveSpecialDays,
  editWebNotice,
} from "@/lib/usd-pricing/edit";
import type { ApiActor } from "@/lib/api/auth";
import { API_SCOPES } from "@/lib/api/token-format";
import { appUrl, assertRange, dayKey, defineTool, ToolInputError, when } from "@/lib/api/tool-kit";

/**
 * Precios en USD de la web para agentes (v268): consultar (lectura) y cargar,
 * editar y publicar (alcance `pricing:write`). Reusan la validación y el
 * guardado de la pantalla Vehículos → Tarifas → Precios en USD
 * (`src/lib/usd-pricing/edit.ts`); todo queda en su historial como
 * «<usuario> · vía agente «token»».
 */

const CATEGORY_KEYS: Record<PriceCategory, string> = {
  lowBase: "low_base",
  lowSpecial: "low_special",
  highBase: "high_base",
  highSpecial: "high_special",
};

const CATEGORY_HELP =
  "Categorías: high_base (temporada alta), high_special (fin de semana largo en temporada alta), low_base (temporada baja) y low_special (fin de semana largo en temporada baja). Un día es «alta» o «baja» por el mes (meses de alta de cada año) y «especial» si está marcado como fin de semana largo.";

function agentAuthor(actor: ApiActor): string {
  return `${actor.userName} · vía agente «${actor.tokenName}»`;
}

function pricesView(p: ModelUsdPrices) {
  return Object.fromEntries(Object.entries(CATEGORY_KEYS).map(([c, k]) => [k, p[c as PriceCategory]]));
}

function arsView(p: ModelUsdPrices, rate: number | null) {
  return Object.fromEntries(Object.entries(CATEGORY_KEYS).map(([c, k]) => [k, usdToArs(p[c as PriceCategory], rate)]));
}

function warningText(w: CoverageWarning): string {
  switch (w.kind) {
    case "missingYear":
      return `${w.year} no tiene calendario y la web ya deja reservar esas fechas: falta cargar sus meses de temporada alta.`;
    case "noSpecialDays":
      return `${w.year} no tiene fines de semana largos cargados.`;
    case "missingPrices":
      return `Faltan precios de ${w.models.join(", ")}.`;
  }
}

const getUsdPricing = defineTool({
  name: "get_usd_pricing",
  title: "Precios en USD de la web",
  description: `Todo lo de Vehículos → Tarifas → Precios en USD: el precio de 1 día en dólares de cada modelo de la web (4 categorías), su equivalente en pesos con el dólar de precios (blue de venta, redondeado a $1.000), el precio de 1 día que cobra hoy la web, los meses de temporada alta de cada año, los fines de semana largos, avisos de lo que falta y el estado de la publicación en la web (lo publicado, si hay cambios sin publicar y qué se mandaría al publicar), y el dólar que usa toda la web (conversor, PayPal, paso de pago) con el aviso de retiros lejanos. ${CATEGORY_HELP} El dólar de precios es solo para la web: el de Caja es otro.`,
  input: z.object({}),
  async run() {
    const data = await getUsdPricingData();
    const now = new Date();
    const calendar = toCalendar(data);
    const rate = data.fx.rate;
    const inputs = publishedInputs(data.models, data.years, data.specialDays);
    const [publish, plan] = await Promise.all([
      getPricingPublishState(inputs),
      rate != null ? planFor(inputs, rate, data.web, now) : Promise.resolve(null),
    ]);
    const webModels = new Map(data.web.models.map((m) => [m.wpCarId, m]));
    return {
      dollar: {
        rate,
        mode: data.fx.mode,
        source: data.fx.source,
        since: when(data.fx.since),
        api_rate: data.fx.autoRate,
        last_checked_at: when(data.fx.lastCheckedAt),
        last_error: data.fx.lastError,
      },
      models: data.models.map((m) => ({
        wp_car_id: m.wpCarId,
        name: m.name,
        units: m.units,
        prices_usd: pricesView(m.prices),
        prices_ars: arsView(m.prices, rate),
        web_1_day_price_ars: webModels.get(m.wpCarId)?.webRates.find(([d]) => d === 1)?.[1] ?? null,
        warnings: priceWarnings(m.prices),
        updated_by: m.updatedByName,
        updated_at: when(m.updatedAt),
      })),
      years: data.years.map((y) => ({ year: y.year, high_months: y.highMonths })),
      long_weekends: groupSpecialRuns(data.specialDays).map((r) => ({ from: r.from, to: r.to, days: r.days, label: r.label })),
      warnings: coverageWarnings(formatDateInput(now), calendar, data.models).map(warningText),
      publish: {
        status: publish.status,
        enabled: publish.enabled,
        published_at: when(publish.publishedAt),
        published_by: publish.publishedByName,
        published_rate: publish.rate,
        last_summary: publish.lastSummary,
        last_error: publish.lastError,
        unpublished_changes: publish.unpublishedChanges,
        can_restore: publish.hasSnapshot,
        would_publish: plan
          ? {
              seasons: plan.seasons.length,
              models: plan.cars.map((c) => c.name),
              skipped: plan.skipped.map((s) => ({ name: s.name, reason: s.reason })),
            }
          : null,
      },
      web_dollar: {
        rate: publish.webFx.sent?.rate ?? null,
        sent_at: when(publish.webFx.sentAt),
        error: publish.webFx.error,
        pending_send: publish.webFx.outdated,
        notice_enabled: publish.webFx.noticeEnabled,
        notice_days: publish.webFx.noticeDays,
        notice_on_web: publish.webFx.sent?.noticeEnabled ?? false,
      },
      recent_edits: data.edits.slice(0, 10).map((e) => ({ at: when(e.createdAt), by: e.authorName, summary: e.summary })),
      url: appUrl("/rates/prices"),
    };
  },
});

const MAX_PREVIEW_DAYS = 62;

const getUsdPricePreview = defineTool({
  name: "get_usd_price_preview",
  title: "Vista previa de precios en USD por día",
  description: `Día por día entre dos fechas (hasta ${MAX_PREVIEW_DAYS} días): la categoría del día, el nombre del fin de semana largo y, por modelo, el precio de 1 día en USD, en pesos con el dólar de precios de hoy y lo que cobra hoy la web ese día (con las temporadas que tiene ahora). Sirve para revisar cómo quedaría la web antes de publicar. ${CATEGORY_HELP}`,
  input: z.object({
    from: dayKey("Desde"),
    to: dayKey("Hasta"),
    wp_car_ids: z.array(z.number().int()).optional().describe("Solo estos modelos (wp_car_id de get_usd_pricing)"),
  }),
  async run(args) {
    assertRange(args.from, args.to);
    const days = (Date.parse(`${args.to}T00:00:00Z`) - Date.parse(`${args.from}T00:00:00Z`)) / 86_400_000 + 1;
    if (days > MAX_PREVIEW_DAYS) throw new ToolInputError(`El rango no puede superar ${MAX_PREVIEW_DAYS} días.`);
    const data = await getUsdPricingData();
    const calendar = toCalendar(data);
    const rate = data.fx.rate;
    const labels = new Map(data.specialDays.map((d) => [d.key, d.label]));
    const webModels = new Map(data.web.models.map((m) => [m.wpCarId, m]));
    const webInput: RatesInput = { seasonRows: data.web.seasonRows, longRentalTiers: data.web.longRentalTiers, now: new Date() };
    const models = args.wp_car_ids?.length ? data.models.filter((m) => args.wp_car_ids!.includes(m.wpCarId)) : data.models;
    if (models.length === 0) throw new ToolInputError("Ninguno de esos modelos está en Precios en USD.");
    const out = [];
    for (let key = args.from; key <= args.to; key = addDaysKey(key, 1)) {
      const category = categoryForDay(key, calendar);
      const web = (id: number) => webModels.get(id);
      out.push({
        date: key,
        category: category ? CATEGORY_KEYS[category] : null,
        category_label: category ? CATEGORY_LABELS[category] : "Sin calendario",
        long_weekend: calendar.specialDays.has(key) ? (labels.get(key) ?? "") : null,
        models: models.map((m) => {
          const usd = category ? m.prices[category] : null;
          const model = web(m.wpCarId);
          return {
            wp_car_id: m.wpCarId,
            usd,
            ars: usdToArs(usd, rate),
            web_now_ars: model ? dayPrice(model, mendozaWallTimeToUtc(`${key}T00:00`), webInput) : null,
          };
        }),
      });
    }
    return { dollar: rate, models: models.map((m) => ({ wp_car_id: m.wpCarId, name: m.name })), days: out };
  },
});

const usdPrice = z
  .number()
  .int()
  .positive()
  .nullable()
  .optional()
  .describe("Dólares enteros; null = sin precio; sin mandar = queda como está");

const setUsdModelPrices = defineTool({
  name: "set_usd_model_prices",
  title: "Cargar precios en USD de un modelo",
  description: `Carga o cambia el precio de 1 día en dólares (enteros) de un modelo de la web, igual que la pantalla Precios en USD. Lo que no se manda queda como está. Queda en el historial a nombre del usuario del token «vía agente». NO cambia la web: para eso, publish_usd_prices_to_web. ${CATEGORY_HELP}`,
  scope: API_SCOPES.pricingWrite,
  input: z
    .object({
      wp_car_id: z.number().int().describe("Modelo (wp_car_id de get_usd_pricing)"),
      low_base: usdPrice,
      low_special: usdPrice,
      high_base: usdPrice,
      high_special: usdPrice,
    })
    .strict(),
  async run(args, actor) {
    const current = await prisma.pricingModelPrice.findUnique({ where: { wpCarId: args.wp_car_id } });
    const raw = {} as Record<PriceCategory, string>;
    for (const [c, k] of Object.entries(CATEGORY_KEYS) as [PriceCategory, keyof typeof args][]) {
      const v = args[k] as number | null | undefined;
      const value = v === undefined ? (current?.[c] ?? null) : v;
      raw[c] = value == null ? "" : String(value);
    }
    const res = await editModelPrices(args.wp_car_id, raw, agentAuthor(actor));
    if ("error" in res) throw new ToolInputError(res.error);
    return { model: res.name, changed: res.changed, prices_usd: pricesView(res.prices), warnings: priceWarnings(res.prices) };
  },
});

const setHighSeasonMonths = defineTool({
  name: "set_high_season_months",
  title: "Meses de temporada alta de un año",
  description:
    "Fija los meses de temporada alta de un año (los demás son baja). Si el año no tenía calendario, lo crea. Decisión del dueño por defecto: alta en enero, febrero, marzo, julio, octubre, noviembre y diciembre. NO cambia la web hasta publicar.",
  scope: API_SCOPES.pricingWrite,
  input: z
    .object({
      year: z.number().int().describe("Año, ej. 2027"),
      months: z.array(z.number().int().min(1).max(12)).describe("Meses de temporada alta (1 = enero … 12 = diciembre)"),
    })
    .strict(),
  async run(args, actor) {
    const res = await editHighMonths(args.year, args.months, agentAuthor(actor));
    if ("error" in res) throw new ToolInputError(res.error);
    return { year: args.year, high_months: [...new Set(args.months)].sort((a, b) => a - b), changed: res.changed };
  },
});

const addLongWeekend = defineTool({
  name: "add_long_weekend",
  title: "Marcar un fin de semana largo",
  description:
    "Marca como fin de semana largo (precio «especial») los días entre dos fechas inclusive, con un nombre (ej. «Carnaval»). Hasta 31 días seguidos. Los días que ya estaban marcados toman el nombre nuevo. Se carga año por año (los feriados cambian). NO cambia la web hasta publicar.",
  scope: API_SCOPES.pricingWrite,
  input: z
    .object({
      from: dayKey("Desde"),
      to: dayKey("Hasta"),
      label: z.string().max(60).default("").describe("Nombre, ej. «Semana Santa»"),
    })
    .strict(),
  async run(args, actor) {
    const res = await editAddSpecialDays(args.from, args.to, args.label, agentAuthor(actor));
    if ("error" in res) throw new ToolInputError(res.error);
    return { from: args.from, to: args.to, days: res.days, label: args.label.trim() || null };
  },
});

const removeLongWeekend = defineTool({
  name: "remove_long_weekend",
  title: "Desmarcar un fin de semana largo",
  description: "Saca la marca de fin de semana largo de los días entre dos fechas inclusive (vuelven a ser alta o baja base). NO cambia la web hasta publicar.",
  scope: API_SCOPES.pricingWrite,
  input: z.object({ from: dayKey("Desde"), to: dayKey("Hasta") }).strict(),
  async run(args, actor) {
    const res = await editRemoveSpecialDays(args.from, args.to, agentAuthor(actor));
    if ("error" in res) throw new ToolInputError(res.error);
    return { removed: res.removed };
  },
});

const setPricingDollar = defineTool({
  name: "set_pricing_dollar",
  title: "Dólar de precios",
  description:
    "Cambia el dólar con el que los precios en USD pasan a pesos en la web (no el de Caja). mode «auto» = blue de venta de dolarapi.com (o bluelytics), consultado cada hora; mode «manual» = fijo en `rate` hasta volver a auto. Si ya hay precios publicados y el dólar se mueve más de 2 % contra el publicado, Andes los republica solo en el próximo sync.",
  scope: API_SCOPES.pricingWrite,
  input: z
    .object({
      mode: z.enum(["auto", "manual"]),
      rate: z.number().positive().optional().describe("Pesos por 1 USD (solo con mode manual), ej. 1705"),
    })
    .strict(),
  async run(args, actor) {
    if (args.mode === "manual") {
      if (args.rate == null) throw new ToolInputError("Con mode «manual» hace falta `rate`.");
      const res = await editManualFx(String(args.rate).replace(".", ","), agentAuthor(actor));
      if ("error" in res) throw new ToolInputError(res.error);
      return { mode: "manual", rate: res.rate };
    }
    if (args.rate != null) throw new ToolInputError("`rate` solo va con mode «manual».");
    const res = await editAutoFx(agentAuthor(actor));
    return { mode: "auto", rate: res.rate, error: res.error ?? null };
  },
});

const publishUsdPrices = defineTool({
  name: "publish_usd_prices_to_web",
  title: "Publicar los precios en USD en la web",
  description:
    "Lleva a VikRentCar (la web) lo cargado hoy con el dólar de precios de hoy, como «Publicar en la web» de la pantalla: el precio de 1 día de cada modelo con los 4 precios (baja base en pesos) y su tabla de alquiler largo, y REEMPLAZA TODAS las temporadas de la web por las de Andes. Los modelos sin los 4 precios quedan como están. La primera vez Andes guarda una foto de la web (se restaura desde la pantalla). Las reservas ya hechas no cambian. Antes de llamarla, mostrale al usuario lo que se mandaría (get_usd_pricing → publish.would_publish) y pedile confirmación. Espera a que termine y devuelve el resultado.",
  scope: API_SCOPES.pricingWrite,
  input: z.object({}).strict(),
  async run(_args, actor) {
    const req = await requestPricingPublish(agentAuthor(actor));
    if (req.error) throw new ToolInputError(req.error);
    const run = await runPricingPublish();
    const state = await getPricingPublishState();
    if (!run.ran) {
      return { status: state.status, message: "Ya había una publicación en curso: esta queda pendiente y se corre en el próximo sync (cada 15 min)." };
    }
    return {
      status: state.status,
      published_at: when(state.publishedAt),
      summary: state.lastSummary,
      error: run.error,
      url: appUrl("/rates/prices"),
    };
  },
});

const setWebNotice = defineTool({
  name: "set_web_usd_notice",
  title: "Aviso de precio en USD en la web",
  description:
    "Prende o apaga el aviso que muestra la web (búsqueda, extras y paso de pago) cuando el retiro es en más de `days` días: «el precio está fijado en dólares y el monto final en pesos depende de la cotización del día en que pagues el total». Solo aparece con los precios en USD publicados. Es un texto para los clientes: confirmalo con el usuario antes.",
  scope: API_SCOPES.pricingWrite,
  input: z
    .object({
      enabled: z.boolean(),
      days: z.number().int().optional().describe("Días de anticipación (1 a 365). Si se omite, queda el que estaba (30 por defecto)."),
    })
    .strict(),
  async run(args, actor) {
    const current = (await getPricingPublishState()).webFx;
    const res = await editWebNotice(args.enabled, args.days ?? current.noticeDays, agentAuthor(actor));
    if ("error" in res) throw new ToolInputError(res.error);
    const push = res.changed ? await syncWebFx(agentAuthor(actor)) : { sent: false, error: null };
    return { enabled: res.enabled, days: res.days, changed: res.changed, sent_to_web: push.sent, error: push.error };
  },
});

export const PRICING_READ_TOOLS = [getUsdPricing, getUsdPricePreview];
export const PRICING_WRITE_TOOLS = [
  setUsdModelPrices,
  setHighSeasonMonths,
  addLongWeekend,
  removeLongWeekend,
  setPricingDollar,
  publishUsdPrices,
  setWebNotice,
];
