/**
 * Adaptador hacia Chakra (chakrahq.com), el BSP (Business Solution Provider)
 * que actúa de intermediario hacia la WhatsApp Cloud API de Meta.
 *
 * Historial de verificación (ver docs/features/whatsapp.md v19/v20 para el detalle completo):
 * primero se armó contra una integración hermana sin acceso a Chakra; se
 * corrigió contra la documentación pública (apidocs.chakrahq.com) — eso SÍ
 * confirmó el prefijo `/v1/ext` en las rutas de mensajería/plantillas y que
 * la respuesta al enviar es `{ _data: { whatsappMessageId } }` (no el shape
 * nativo de Meta) — pero esa misma corrección asumió mal el formato del
 * webhook ENTRANTE. Contra una cuenta real (2026-09-06, con el toggle
 * "Pass-through webhook" activado en Chakra), el payload entrante **es el
 * formato nativo de la Cloud API de Meta** (`entry[].changes[].value...`,
 * timestamp en SEGUNDOS) — el formato propio `{event, payload}` que describe
 * `apidocs.chakrahq.com/doc-919167` corresponde a otro modo de webhook de
 * Chakra, no al pass-through. `parseInboundEvent` ya está verificado contra
 * un payload real capturado en producción.
 *
 * `uploadMedia`/envío de adjuntos salientes (v75/v76/v77) tuvo DOS hipótesis
 * de ruta seguidas que dieron 404 real contra la cuenta (v76: copiando
 * `downloadMedia`; v77: copiando el patrón de `messages`) — en los dos casos
 * el error de fondo no era la ruta sino el **diseño**: se asumía que subir
 * un adjunto devuelve un `media_id` de Meta para mandarlo después por
 * `{id: mediaId}` (como la Cloud API nativa). Confirmado contra la
 * documentación pública real de Chakra (apidocs.chakrahq.com/api-11313630 y
 * api-22547477, 2026-10-17): Chakra NO expone ese flujo — subir un archivo
 * (`POST /v1/ext/plugin/whatsapp/{pluginId}/upload-public-media`) devuelve
 * una **URL pública** (`_data.publicMediaUrl`), y se manda por `{link: url}`
 * en el mensaje, no por `{id}`. Sin verificar todavía con un envío real
 * exitoso — es la primera vez que esta corrección se apoya en la
 * documentación oficial en vez de en una hipótesis por analogía, así que la
 * confianza es mayor, pero sigue pendiente de confirmar.
 */

import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import type { WhatsAppMediaKind } from "@prisma/client";
import type { InboundReferral } from "@/lib/whatsapp/source";
import {
  UNSUPPORTED_TEXT,
  contactsText,
  locationText,
  type MetaContact,
  type MetaLocation,
} from "@/lib/whatsapp/special-messages";

const API_ROOT = "https://api.chakrahq.com";
const EXT_BASE = `${API_ROOT}/v1/ext`; // mensajería y plantillas
const API_VERSION = "v22.0"; // versión de la Cloud API que Chakra pasa a Meta
const REQUEST_TIMEOUT_MS = 15_000; // sin esto, un Chakra caído/lento cuelga la acción del usuario sin límite

export interface ChakraAccount {
  phoneNumberId: string;
  pluginId: string;
  accessToken: string;
}

export class ChakraApiError extends Error {
  constructor(
    message: string,
    public status: number,
  ) {
    super(message);
    this.name = "ChakraApiError";
  }
}

async function chakraRequest<T>(
  fullUrl: string,
  init: { method?: string; body?: unknown; accessToken: string },
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(fullUrl, {
      method: init.method ?? "GET",
      headers: {
        Authorization: `Bearer ${init.accessToken}`,
        ...(init.body ? { "Content-Type": "application/json" } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    throw new ChakraApiError(`No se pudo conectar con Chakra: ${err instanceof Error ? err.message : err}`, 0);
  }
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new ChakraApiError(`Chakra respondió ${res.status}: ${detail.slice(0, 300)}`, res.status);
  }
  return res.json() as Promise<T>;
}

// --- Envío -------------------------------------------------------------

interface SendResult {
  waMessageId: string;
}

// Chakra envuelve la respuesta en `_data` en vez de devolver el shape nativo
// de Meta (`{ messages: [{ id }] }`).
interface ChakraSendResponse {
  _data: { whatsappMessageId: string };
}

/**
 * v240: "Responder" a un mensaje puntual. Es el `context` de la Cloud API de
 * Meta (el cliente ve la cita arriba de la respuesta). Chakra reenvía el body
 * tal cual a Meta en esta ruta; sin verificar todavía con un envío real.
 */
function replyContext(replyToWaId: string | undefined) {
  return replyToWaId ? { context: { message_id: replyToWaId } } : {};
}

/** Manda un mensaje de texto libre. Solo válido dentro de la ventana de 24hs. */
export async function sendSessionTextMessage(
  account: ChakraAccount,
  toE164: string,
  text: string,
  replyToWaId?: string,
): Promise<SendResult> {
  const res = await chakraRequest<ChakraSendResponse>(
    `${EXT_BASE}/plugin/whatsapp/${account.pluginId}/api/${API_VERSION}/${account.phoneNumberId}/messages`,
    {
      method: "POST",
      accessToken: account.accessToken,
      body: {
        messaging_product: "whatsapp",
        to: toE164.replace(/^\+/, ""),
        ...replyContext(replyToWaId),
        type: "text",
        text: { body: text },
      },
    },
  );
  return { waMessageId: res._data.whatsappMessageId };
}

/** Manda una plantilla aprobada — la única forma de retomar fuera de la ventana de 24hs. */
export async function sendTemplateMessage(
  account: ChakraAccount,
  toE164: string,
  template: { name: string; language: string },
  variables: string[],
): Promise<SendResult> {
  const res = await chakraRequest<ChakraSendResponse>(
    `${EXT_BASE}/plugin/whatsapp/${account.pluginId}/api/${API_VERSION}/${account.phoneNumberId}/messages`,
    {
      method: "POST",
      accessToken: account.accessToken,
      body: {
        messaging_product: "whatsapp",
        to: toE164.replace(/^\+/, ""),
        type: "template",
        template: {
          name: template.name,
          language: { policy: "deterministic", code: template.language },
          ...(variables.length > 0
            ? { components: [{ type: "body", parameters: variables.map((text) => ({ type: "text", text })) }] }
            : {}),
        },
      },
    },
  );
  return { waMessageId: res._data.whatsappMessageId };
}

/**
 * Sube un adjunto (lo que el equipo manda, no lo que llega) al endpoint
 * "Upload Public Media" de Chakra — confirmado contra la documentación real
 * (apidocs.chakrahq.com/api-11313630, 2026-10-17), después de que las dos
 * hipótesis anteriores (v76/v77, que asumían un flujo tipo "subir → media_id
 * de Meta → mandar por id", copiado de la Cloud API nativa) dieran 404 real.
 * Chakra no expone ese flujo: esto sube el archivo y devuelve una URL
 * **pública** (accesible por cualquiera que la tenga, sin autenticación —
 * limitación del proveedor, no de Andes) para mandarla por `link` en
 * `sendMediaByLink`. Sin confirmar todavía con un envío real exitoso.
 */
export async function uploadMedia(
  account: ChakraAccount,
  file: { buffer: Buffer; mimeType: string; filename: string },
): Promise<{ mediaUrl: string }> {
  const form = new FormData();
  form.append("file", new Blob([new Uint8Array(file.buffer)], { type: file.mimeType }), file.filename);
  form.append("filename", file.filename);

  const url = `${EXT_BASE}/plugin/whatsapp/${account.pluginId}/upload-public-media`;
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${account.accessToken}` },
      body: form,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
  } catch (err) {
    console.error(`[whatsapp] uploadMedia: no se pudo conectar con Chakra (${url})`, err);
    throw new ChakraApiError(`No se pudo conectar con Chakra: ${err instanceof Error ? err.message : err}`, 0);
  }
  const bodyText = await res.text();
  if (!res.ok) {
    console.error(`[whatsapp] uploadMedia: Chakra respondió ${res.status} en ${url}\nCuerpo: ${bodyText.slice(0, 1000)}`);
    throw new ChakraApiError(`Chakra respondió ${res.status} al subir el adjunto: ${bodyText.slice(0, 300)}`, res.status);
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(bodyText);
  } catch {
    throw new ChakraApiError(`Respuesta no-JSON al subir el adjunto: ${bodyText.slice(0, 300)}`, res.status);
  }
  const mediaUrl = (parsed as { _data?: { publicMediaUrl?: string } })?._data?.publicMediaUrl;
  if (!mediaUrl) {
    console.error(`[whatsapp] uploadMedia: sin publicMediaUrl en la respuesta de ${url}\nCuerpo: ${bodyText.slice(0, 1000)}`);
    throw new ChakraApiError(`No se encontró la URL del adjunto en la respuesta: ${bodyText.slice(0, 300)}`, res.status);
  }
  return { mediaUrl };
}

/** Manda una imagen/video/documento ya subido (ver `uploadMedia`) por su URL pública, con caption opcional. */
export async function sendMediaByLink(
  account: ChakraAccount,
  toE164: string,
  media: { waType: "image" | "video" | "document"; mediaUrl: string; caption?: string; filename?: string },
  replyToWaId?: string,
): Promise<SendResult> {
  const mediaObject: Record<string, string> = { link: media.mediaUrl };
  if (media.caption) mediaObject.caption = media.caption;
  if (media.waType === "document" && media.filename) mediaObject.filename = media.filename;

  const res = await chakraRequest<ChakraSendResponse>(
    `${EXT_BASE}/plugin/whatsapp/${account.pluginId}/api/${API_VERSION}/${account.phoneNumberId}/messages`,
    {
      method: "POST",
      accessToken: account.accessToken,
      body: {
        messaging_product: "whatsapp",
        to: toE164.replace(/^\+/, ""),
        ...replyContext(replyToWaId),
        type: media.waType,
        [media.waType]: mediaObject,
      },
    },
  );
  return { waMessageId: res._data.whatsappMessageId };
}

// --- Plantillas ----------------------------------------------------------

export interface ChakraTemplate {
  externalId: string;
  name: string;
  language: string;
  status: string;
  bodyText: string;
  variableCount: number;
}

function countVariables(bodyText: string): number {
  const matches = bodyText.match(/\{\{\d+\}\}/g);
  return matches ? new Set(matches).size : 0;
}

/** Lista las plantillas cargadas en la WABA (aprobadas, pendientes y rechazadas). */
export async function listTemplates(
  account: { wabaId: string; pluginId: string; accessToken: string },
): Promise<ChakraTemplate[]> {
  const res = await chakraRequest<{
    data: { id: string; name: string; language: string; status: string; components: { type: string; text?: string }[] }[];
  }>(`${EXT_BASE}/plugin/whatsapp/api/${API_VERSION}/${account.wabaId}/message_templates`, {
    accessToken: account.accessToken,
  });
  return res.data.map((t) => {
    const body = t.components.find((c) => c.type === "BODY")?.text ?? "";
    return {
      externalId: t.id,
      name: t.name,
      language: t.language,
      status: t.status,
      bodyText: body,
      variableCount: countVariables(body),
    };
  });
}

// --- Media -----------------------------------------------------------------

const MEDIA_KIND_BY_TYPE: Record<string, WhatsAppMediaKind> = {
  image: "image",
  audio: "audio",
  video: "video",
  document: "document",
  sticker: "sticker",
};

/** Descarga los bytes de un adjunto entrante. Chakra resuelve en un solo paso.
 *  Ojo: esta ruta NO lleva el prefijo `/v1/ext` (a diferencia de mensajería/plantillas). */
export async function downloadMedia(
  account: ChakraAccount,
  mediaId: string,
): Promise<{ buffer: Buffer; mimeType: string }> {
  const res = await fetch(`${API_ROOT}/v2/whatsapp/${API_VERSION}/media/${mediaId}/show`, {
    headers: { Authorization: `Bearer ${account.accessToken}` },
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!res.ok) {
    throw new ChakraApiError(`No se pudo descargar el adjunto (${res.status})`, res.status);
  }
  const mimeType = res.headers.get("content-type") ?? "application/octet-stream";
  const buffer = Buffer.from(await res.arrayBuffer());
  return { buffer, mimeType };
}

// --- Webhook: verificación de firma + parseo --------------------------------

/**
 * Verifica la firma HMAC-SHA256 del webhook sobre el body crudo, con el
 * secreto de equipo (Chakra → Admin → Team → Secrets). El header
 * `X-Chakra-Signature-256` NUNCA lleva el prefijo "sha256=" (a diferencia del
 * webhook nativo de Meta) — se tolera igual por robustez si algún día cambia.
 */
export function verifyWebhookSignature(rawBody: string, signatureHeader: string | null, secret: string): boolean {
  if (!signatureHeader) return false;
  const provided = signatureHeader.startsWith("sha256=") ? signatureHeader.slice(7) : signatureHeader;
  const expected = createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  const providedBuf = Buffer.from(provided, "hex");
  const expectedBuf = Buffer.from(expected, "hex");
  if (providedBuf.length !== expectedBuf.length) return false;
  return timingSafeEqual(providedBuf, expectedBuf);
}

export interface InboundMessageEvent {
  waMessageId: string;
  fromE164: string;
  timestamp: Date;
  contactName?: string;
  /** Anuncio desde el que escribió (Click to WhatsApp). Forma tomada de la doc de Meta, sin verificar contra un payload real. */
  referral?: InboundReferral;
  text?: string;
  media?: { mediaId: string; mimeType: string | null; kind: WhatsAppMediaKind; fileName?: string };
  /** v240: el cliente citó este mensaje ("Responder" en WhatsApp). */
  replyToWaId?: string;
}

interface MetaMessage {
  id: string;
  from: string;
  timestamp: string; // segundos, no milisegundos
  type: string;
  text?: { body: string };
  image?: { id: string; mime_type: string; caption?: string };
  audio?: { id: string; mime_type: string };
  video?: { id: string; mime_type: string; caption?: string };
  document?: { id: string; mime_type: string; caption?: string; filename?: string };
  sticker?: { id: string; mime_type: string };
  location?: MetaLocation;
  contacts?: MetaContact[];
  button?: { text?: string };
  interactive?: { button_reply?: { title?: string }; list_reply?: { title?: string } };
  referral?: { source_url?: string; headline?: string };
  /** Mensaje citado. Forma de la referencia de Meta (`context.id`), sin verificar contra un payload real. */
  context?: { id?: string; from?: string };
}

/**
 * Normaliza el payload del webhook a una lista de mensajes entrantes.
 *
 * ⚠️ CONFIRMADO CONTRA UNA CUENTA REAL (2026-09-06, ver docs/features/whatsapp.md v20): con
 * el toggle "Pass-through webhook" de Chakra activado, el payload que llega
 * es el formato NATIVO de la Cloud API de Meta (`entry[].changes[].value...`,
 * timestamp en SEGUNDOS) — no el formato propio `{event, payload}` que
 * describe `apidocs.chakrahq.com/doc-919167` (ese doc aplica a otro modo de
 * webhook de Chakra, no al pass-through). Devuelve `[]` para cualquier
 * `change` que no sea `field:"messages"` con `value.messages` (status de
 * entrega, sync de historial con `field:"history"`, facturación, etc.) —
 * fuera de alcance del inbox, se ignoran sin romper el webhook.
 */
export function parseInboundEvent(payload: unknown): InboundMessageEvent[] {
  const events: InboundMessageEvent[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return events;

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const value = (change as { value?: { messages?: MetaMessage[]; contacts?: { profile?: { name?: string } }[] } })
        ?.value;
      const messages = value?.messages;
      if (!Array.isArray(messages)) continue;
      const contactName = value?.contacts?.[0]?.profile?.name;

      for (const m of messages) {
        const base = {
          waMessageId: m.id,
          fromE164: `+${m.from}`,
          timestamp: new Date(Number(m.timestamp) * 1000),
          contactName,
          ...(m.referral ? { referral: { sourceUrl: m.referral.source_url, headline: m.referral.headline } } : {}),
          ...(m.context?.id ? { replyToWaId: m.context.id } : {}),
        };
        const mediaField = m.image ?? m.audio ?? m.video ?? m.document ?? m.sticker;
        if (m.type === "text" && m.text) {
          events.push({ ...base, text: m.text.body });
        } else if (mediaField && m.type in MEDIA_KIND_BY_TYPE) {
          events.push({
            ...base,
            text: (mediaField as { caption?: string }).caption,
            media: {
              mediaId: mediaField.id,
              mimeType: mediaField.mime_type ?? null,
              kind: MEDIA_KIND_BY_TYPE[m.type],
              ...(m.document?.filename ? { fileName: m.document.filename } : {}),
            },
          });
        } else if (m.type === "location" && m.location) {
          // v175: antes se descartaban; el bot necesita la dirección (o pedirla escrita).
          events.push({ ...base, text: locationText(m.location) });
        } else if (m.type === "contacts" && Array.isArray(m.contacts)) {
          events.push({ ...base, text: contactsText(m.contacts) });
        } else if (m.type === "button" && m.button?.text) {
          events.push({ ...base, text: m.button.text });
        } else if (m.type === "interactive" && (m.interactive?.button_reply?.title || m.interactive?.list_reply?.title)) {
          events.push({ ...base, text: m.interactive.button_reply?.title ?? m.interactive.list_reply?.title });
        } else if (m.type === "unsupported") {
          // La ubicación en tiempo real llega así: la API de WhatsApp no la entrega.
          events.push({ ...base, text: UNSUPPORTED_TEXT });
        }
        // Las reacciones (y cualquier otro tipo) se ignoran a propósito.
      }
    }
  }
  return events;
}

export interface OutboundEchoEvent {
  waMessageId: string;
  toE164: string;
  timestamp: Date;
  text?: string;
  media?: { mediaId: string; mimeType: string | null; kind: WhatsAppMediaKind; fileName?: string };
  replyToWaId?: string;
}

interface MetaMessageEcho extends Omit<MetaMessage, "from"> {
  from: string; // número del negocio — no se usa, la conversación se resuelve por `to`
  to: string; // número del contacto
}

/**
 * Normaliza el webhook `field:"smb_message_echoes"` — mensajes que alguien
 * del equipo mandó a mano desde la app de WhatsApp Business o WhatsApp Web
 * vinculado al mismo número (Coexistence), no vía Andes. Forma tomada de la
 * referencia oficial de Meta (developers.facebook.com/documentation/
 * business-messaging/whatsapp/webhooks/reference/smb_message_echoes) — a
 * diferencia de `parseInboundEvent`, **todavía no se verificó contra un
 * payload real** (esta cuenta no tiene Coexistence probado). Si los mensajes
 * contestados desde la app no aparecen como respondidos en Andes, revisar
 * los logs de Railway para confirmar la forma real del payload antes de
 * seguir ajustando esto a ciegas (mismo método que se usó para
 * `parseInboundEvent`, ver docs/features/whatsapp.md v20).
 *
 * `type: "edit"` y `"revoke"` (el usuario editó o borró un mensaje ya
 * mandado desde la app) se ignoran a propósito — fuera de alcance del MVP,
 * el mensaje original queda como se guardó.
 */
export function parseOutboundEchoEvents(payload: unknown): OutboundEchoEvent[] {
  const events: OutboundEchoEvent[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return events;

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const { field, value } = change as { field?: string; value?: { message_echoes?: MetaMessageEcho[] } };
      if (field !== "smb_message_echoes") continue;
      const echoes = value?.message_echoes;
      if (!Array.isArray(echoes)) continue;

      for (const m of echoes) {
        if (m.type === "edit" || m.type === "revoke") continue;
        const base = {
          waMessageId: m.id,
          toE164: `+${m.to}`,
          timestamp: new Date(Number(m.timestamp) * 1000),
          ...(m.context?.id ? { replyToWaId: m.context.id } : {}),
        };
        const mediaField = m.image ?? m.audio ?? m.video ?? m.document ?? m.sticker;
        if (m.type === "text" && m.text) {
          events.push({ ...base, text: m.text.body });
        } else if (mediaField && m.type in MEDIA_KIND_BY_TYPE) {
          events.push({
            ...base,
            text: (mediaField as { caption?: string }).caption,
            media: {
              mediaId: mediaField.id,
              mimeType: mediaField.mime_type ?? null,
              kind: MEDIA_KIND_BY_TYPE[m.type],
              ...(m.document?.filename ? { fileName: m.document.filename } : {}),
            },
          });
        }
      }
    }
  }
  return events;
}

export type DeliveryStatus = "sent" | "delivered" | "read" | "failed";

export interface StatusEvent {
  waMessageId: string;
  status: DeliveryStatus;
  /** Solo en `failed`: el motivo que da Meta, armado para mostrarlo en el chat. */
  error?: string;
}

interface MetaStatusError {
  code?: number;
  title?: string;
  message?: string;
  error_data?: { details?: string };
}

const DELIVERY_STATUSES: readonly DeliveryStatus[] = ["sent", "delivered", "read", "failed"];

/** "131053 · Media upload error · <detalle>": código, título y detalle, sin repetir lo mismo dos veces. */
export function formatStatusError(errors: MetaStatusError[] | undefined): string | undefined {
  const e = errors?.[0];
  if (!e) return undefined;
  const parts = [e.code ? String(e.code) : undefined, e.title, e.message, e.error_data?.details]
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p));
  const unique = parts.filter((p, i) => parts.indexOf(p) === i);
  return unique.length ? unique.join(" · ") : undefined;
}

/**
 * Normaliza los estados de entrega (`value.statuses[]` de `field:"messages"`):
 * Meta avisa así si un mensaje saliente se envió, se entregó, se leyó o
 * falló. Un envío que Chakra aceptó puede fallar después (por ejemplo, si Meta
 * no puede bajar el adjunto del link): la única forma de enterarse es esta.
 * Forma tomada de la referencia de Meta (`statuses[].id/status/errors`),
 * **sin verificar todavía contra un payload real del pass-through de Chakra**
 * (v237): por eso cada `failed` se loguea entero en `processWhatsAppWebhook`.
 * Estados desconocidos (`deleted`, `warning`…) se ignoran.
 */
export function parseStatusEvents(payload: unknown): StatusEvent[] {
  const events: StatusEvent[] = [];
  const entries = (payload as { entry?: unknown[] })?.entry;
  if (!Array.isArray(entries)) return events;

  for (const entry of entries) {
    const changes = (entry as { changes?: unknown[] })?.changes;
    if (!Array.isArray(changes)) continue;
    for (const change of changes) {
      const statuses = (change as { value?: { statuses?: unknown[] } })?.value?.statuses;
      if (!Array.isArray(statuses)) continue;
      for (const raw of statuses) {
        const s = raw as { id?: string; status?: string; errors?: MetaStatusError[] };
        if (!s?.id || !DELIVERY_STATUSES.includes(s.status as DeliveryStatus)) continue;
        const status = s.status as DeliveryStatus;
        events.push({
          waMessageId: s.id,
          status,
          ...(status === "failed" ? { error: formatStatusError(s.errors) ?? "Sin motivo informado por Meta" } : {}),
        });
      }
    }
  }
  return events;
}

/**
 * Si un estado nuevo pisa al que ya tiene el mensaje. Los webhooks pueden
 * llegar desordenados: nunca se vuelve atrás (leído no pasa a entregado), y
 * un `failed` solo pisa a `sent` o a nada (Meta no falla algo ya entregado).
 */
export function shouldApplyStatus(current: DeliveryStatus | null, next: DeliveryStatus): boolean {
  if (current === next) return false;
  if (next === "failed") return current === null || current === "sent";
  if (current === "failed") return false;
  const rank: Record<Exclude<DeliveryStatus, "failed">, number> = { sent: 1, delivered: 2, read: 3 };
  return current === null || rank[next] > rank[current];
}
