import type { PublishStatus } from "./publish";

/**
 * Un solo dólar en toda la web (v273). Andes le manda a andes-sync (`PUT /fx`)
 * la cotización que tiene que usar la web: el conversor de VikRentCar, el
 * PayPal en USD y el paso de pago la toman de `mdz-fx`, que la lee de ahí.
 * Junto va el aviso para retiros a más de N días.
 */

export type WebFxPayload = {
  /** Pesos por dólar. */
  rate: number;
  /** Aviso «el precio está en USD» para retiros a más de `noticeDays` días. */
  noticeEnabled: boolean;
  noticeDays: number;
};

export const WEB_NOTICE_DAYS_MIN = 1;
export const WEB_NOTICE_DAYS_MAX = 365;
export const WEB_NOTICE_DAYS_DEFAULT = 30;

export type WebFxInput = {
  publishEnabled: boolean;
  publishStatus: PublishStatus;
  /** Dólar con el que se publicaron (o se van a publicar) los precios. */
  publishedRate: number | null;
  /** Dólar de precios de hoy. */
  currentRate: number | null;
  noticeEnabled: boolean;
  noticeDays: number;
  /** Lo último que aceptó la web. */
  sent: WebFxPayload | null;
};

/**
 * Lo que tiene que tener la web, o null si no hay dólar todavía.
 *
 * - Con los precios publicados, el dólar es **el de la publicación**: los
 *   pesos de la web salieron de ahí, así que un auto de USD 50 se ve a USD 50.
 *   Mientras una republicación está en curso o falló, la web sigue con el que
 *   tenía (sus pesos todavía son los viejos).
 * - Sin publicar (o restaurada), el dólar de precios de hoy.
 * - El aviso solo va con los precios publicados: si no, la web no cobra en
 *   dólares y el aviso diría algo falso.
 */
export function desiredWebFx(input: WebFxInput): WebFxPayload | null {
  let rate: number | null;
  if (!input.publishEnabled) rate = input.currentRate;
  else if (input.publishStatus === "ok") rate = input.publishedRate;
  else rate = input.sent?.rate ?? input.publishedRate ?? input.currentRate;
  if (rate == null || !(rate > 0)) return null;
  return {
    rate,
    noticeEnabled: input.publishEnabled && input.noticeEnabled,
    noticeDays: input.noticeDays,
  };
}

export function sameWebFx(a: WebFxPayload | null, b: WebFxPayload | null): boolean {
  if (!a || !b) return a === b;
  return a.rate === b.rate && a.noticeEnabled === b.noticeEnabled && a.noticeDays === b.noticeDays;
}

/** Lee lo guardado en `PricingPublish.webFxSent` (JSON). */
export function parseWebFxPayload(value: unknown): WebFxPayload | null {
  if (!value || typeof value !== "object") return null;
  const v = value as Record<string, unknown>;
  const rate = Number(v.rate);
  const days = Number(v.noticeDays);
  if (!(rate > 0) || !Number.isInteger(days)) return null;
  return { rate, noticeEnabled: v.noticeEnabled === true, noticeDays: days };
}

/** Días del aviso como se escriben en la pantalla o los manda un agente. */
export function parseNoticeDays(raw: string | number): { value: number } | { error: string } {
  const text = String(raw).trim();
  if (!/^\d+$/.test(text)) return { error: "Los días tienen que ser un número entero." };
  const value = Number(text);
  if (value < WEB_NOTICE_DAYS_MIN || value > WEB_NOTICE_DAYS_MAX) {
    return { error: `Los días van de ${WEB_NOTICE_DAYS_MIN} a ${WEB_NOTICE_DAYS_MAX}.` };
  }
  return { value };
}
