import "server-only";
import { env } from "@/lib/env";
import { utcToVikRentCarUnix } from "@/lib/datetime";
// Mismo transporte que el sync (fuerza IPv4 primero, ver rest-source.ts).
import "@/lib/sync/rest-source";

/**
 * Escritura en la web por andes-sync (v198, plugin ≥ 1.13.0): la única que
 * hace Andes: bloqueos de autos, la ocupación de las reservas manuales (v201)
 * y los cambios de las órdenes que entraron por la web (v216, ≥ 1.15.0). Usa `WP_REST_WRITE_TOKEN`, que
 * es otro token que el del sync. Nunca tira: devuelve el motivo para guardarlo
 * en el bloqueo y reintentar en el próximo sync.
 */

export type WebBlockPayload = {
  /** Id del bloqueo en Andes: va como marca en la orden y hace idempotente el alta. */
  ref: string;
  startAt: Date;
  endAt: Date;
  note: string;
  author: string | null;
  /**
   * Reserva manual de Andes (v201) en vez de un bloqueo: con andes-sync ≥
   * 1.14.0 la orden lleva el nombre del cliente; uno anterior lo ignora y la
   * muestra como BLOQUEO, con `note` como motivo.
   */
  rental?: { clientName: string };
};

export type WebBlockResult =
  | { ok: true; orderId: number }
  | {
      ok: false;
      /**
       * - `unavailable`: la web tiene esa unidad ocupada (409). Reintentar no sirve hasta que cambie algo.
       * - `gone`: la orden ya no está vigente en la web (cancelada a mano, 404/410): hay que volver a crearla.
       * - `config`: falta configurar la escritura (Andes o WordPress) o el plugin es viejo.
       * - `error`: red, timeout o error de WordPress: se reintenta.
       */
      kind: "unavailable" | "gone" | "config" | "error";
      message: string;
    };

function vrcRange(startAt: Date, endAt: Date) {
  return { startUnix: utcToVikRentCarUnix(startAt), endUnix: utcToVikRentCarUnix(endAt) };
}

function kindFields(input: WebBlockPayload) {
  return input.rental ? { kind: "rental", name: input.rental.clientName } : {};
}

type SendResult =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; kind: "unavailable" | "gone" | "config" | "error"; message: string };

async function call(
  method: "POST" | "PUT" | "DELETE",
  path: string,
  body?: unknown,
  minVersion = "1.13.0",
): Promise<WebBlockResult> {
  const r = await send(method, path, body, minVersion);
  if (!r.ok) return r;
  if (typeof r.data.orderId === "number") return { ok: true, orderId: r.data.orderId };
  return { ok: false, kind: "error", message: typeof r.data.message === "string" ? r.data.message : "La web no devolvió la orden." };
}

async function send(
  method: "POST" | "PUT" | "DELETE",
  path: string,
  body: unknown,
  minVersion: string,
): Promise<SendResult> {
  const token = env.wpRestWriteToken;
  if (!env.hasWpRest || !token) {
    return { ok: false, kind: "config", message: "La escritura en la web no está configurada (falta WP_REST_WRITE_TOKEN en Andes)." };
  }
  let res: Response;
  try {
    res = await fetch(`${env.wpRest.url.replace(/\/$/, "")}/${path}`, {
      method,
      headers: {
        "X-Andes-Token": token,
        Accept: "application/json",
        ...(body ? { "Content-Type": "application/json" } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    return { ok: false, kind: "error", message: `No se pudo conectar con la web (${msg}).` };
  }
  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  const message = typeof data?.message === "string" ? data.message : `La web respondió ${res.status}.`;
  if (res.ok && data && typeof data === "object") return { ok: true, data };
  if (res.status === 409) return { ok: false, kind: "unavailable", message };
  if (res.status === 404 && data?.code === "rest_no_route") {
    return { ok: false, kind: "config", message: `El plugin andes-sync de la web es viejo: hace falta la versión ${minVersion} o posterior.` };
  }
  if (res.status === 404 || res.status === 410) return { ok: false, kind: "gone", message };
  if (res.status === 401 || (res.status === 503 && data?.code === "andes_no_write_token")) {
    return { ok: false, kind: "config", message: `La web no acepta la escritura: ${message}` };
  }
  return { ok: false, kind: "error", message };
}

export function createWebBlock(
  input: WebBlockPayload & { idcar: number; carindex: number | null },
): Promise<WebBlockResult> {
  return call("POST", "blocks", {
    ref: input.ref,
    idcar: input.idcar,
    carindex: input.carindex,
    ...vrcRange(input.startAt, input.endAt),
    note: input.note,
    author: input.author ?? "",
    ...kindFields(input),
  });
}

export function updateWebBlock(orderId: number, input: WebBlockPayload): Promise<WebBlockResult> {
  return call("PUT", `blocks/${orderId}`, {
    ref: input.ref,
    ...vrcRange(input.startAt, input.endAt),
    note: input.note,
    author: input.author ?? "",
    ...kindFields(input),
  });
}

export function releaseWebBlock(orderId: number, ref: string, author: string | null): Promise<WebBlockResult> {
  const qs = new URLSearchParams({ ref, ...(author ? { author } : {}) });
  return call("DELETE", `blocks/${orderId}?${qs.toString()}`);
}

/** Cambio de una orden que entró por la web (v216): lo que dice Andes. */
export type WebOrderEdit = {
  startAt: Date;
  endAt: Date;
  idcar: number;
  carindex: number | null;
  /** Total de Andes; null = no se toca el de la web. */
  total: number | null;
  author: string | null;
};

const ORDERS_MIN_VERSION = "1.15.0";

export function updateWebOrder(orderId: number, input: WebOrderEdit): Promise<WebBlockResult> {
  return call(
    "PUT",
    `orders/${orderId}`,
    {
      ...vrcRange(input.startAt, input.endAt),
      idcar: input.idcar,
      carindex: input.carindex,
      total: input.total,
      author: input.author ?? "",
    },
    ORDERS_MIN_VERSION,
  );
}

export function cancelWebOrder(orderId: number, author: string | null): Promise<WebBlockResult> {
  const qs = new URLSearchParams(author ? { author } : {});
  const q = qs.toString();
  return call("DELETE", `orders/${orderId}${q ? `?${q}` : ""}`, undefined, ORDERS_MIN_VERSION);
}

export type WebRatesResult =
  | { ok: true; updated: number; missing: number[] }
  | { ok: false; kind: "unavailable" | "gone" | "config" | "error"; message: string };

/**
 * Precios por cantidad de días de un modelo (v221, andes-sync ≥ 1.17.0): la
 * web cambia el costo de las filas que ya tiene y devuelve los días que no.
 */
export async function updateWebRates(
  idcar: number,
  rates: { days: number; cost: number }[],
  author: string | null,
): Promise<WebRatesResult> {
  const r = await send("PUT", `rates/${idcar}`, { rates, author: author ?? "" }, "1.17.0");
  if (!r.ok) return r;
  const missing = Array.isArray(r.data.missing) ? r.data.missing.filter((d): d is number => typeof d === "number") : [];
  return { ok: true, updated: typeof r.data.updated === "number" ? r.data.updated : 0, missing };
}

/** Una fila de `wp_vikrentcar_seasons` tal cual la devuelve `GET /seasons?raw=1` (andes-sync 1.18.0). */
export type RawWebSeasonRow = Record<string, string | number | null>;

/**
 * Todas las temporadas de la web con todas sus columnas: la foto que guarda
 * Andes antes de reemplazarlas (precios en USD, v268). Con el token de lectura.
 */
export async function fetchWebSeasonsRaw(): Promise<
  { ok: true; seasons: RawWebSeasonRow[] } | { ok: false; kind: "config" | "error"; message: string }
> {
  if (!env.hasWpRest) return { ok: false, kind: "config", message: "La conexión con la web no está configurada." };
  const { url, token } = env.wpRest;
  let res: Response;
  try {
    res = await fetch(`${url.replace(/\/$/, "")}/seasons?raw=1`, {
      headers: { "X-Andes-Token": token, Accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(20_000),
    });
  } catch (e) {
    return { ok: false, kind: "error", message: `No se pudo conectar con la web (${e instanceof Error ? e.message : String(e)}).` };
  }
  const data = (await res.json().catch(() => null)) as { seasons?: unknown; raw?: unknown } | null;
  if (!res.ok || !data || !Array.isArray(data.seasons)) {
    return { ok: false, kind: "error", message: `La web respondió ${res.status} al leer las temporadas.` };
  }
  // Un plugin < 1.18.0 ignora ?raw=1 y devuelve el formato resumido (o nada, con la tarifa sin compartir):
  // sin la marca `raw` la foto podría quedar vacía y «Restaurar» borraría todo.
  const rows = data.seasons as RawWebSeasonRow[];
  if (data.raw !== true || rows.some((r) => !("id" in r) || !("diffcost" in r))) {
    return { ok: false, kind: "config", message: "El plugin andes-sync de la web es viejo: hace falta la versión 1.18.0 o posterior." };
  }
  return { ok: true, seasons: rows };
}

export type WebSeasonsResult =
  | { ok: true; deleted: number; inserted: number }
  | { ok: false; kind: "unavailable" | "gone" | "config" | "error"; message: string };

/** Reemplaza TODAS las temporadas de la web (andes-sync 1.18.0, en una transacción). */
export async function replaceWebSeasons(seasons: unknown[], author: string | null): Promise<WebSeasonsResult> {
  const r = await send("PUT", "seasons", { seasons, author: author ?? "" }, "1.18.0");
  if (!r.ok) return r;
  return {
    ok: true,
    deleted: typeof r.data.deleted === "number" ? r.data.deleted : 0,
    inserted: typeof r.data.inserted === "number" ? r.data.inserted : 0,
  };
}

export type WebFxResult = { ok: true } | { ok: false; kind: "unavailable" | "gone" | "config" | "error"; message: string };

/** El dólar que usa toda la web y el aviso de retiros lejanos (andes-sync 1.19.0, v273). */
export async function putWebFx(
  payload: { rate: number; noticeEnabled: boolean; noticeDays: number },
  author: string | null,
): Promise<WebFxResult> {
  const r = await send(
    "PUT",
    "fx",
    { rate: payload.rate, notice_enabled: payload.noticeEnabled, notice_days: payload.noticeDays, author: author ?? "" },
    "1.19.0",
  );
  if (!r.ok) return r;
  return { ok: true };
}
