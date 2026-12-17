import { formatDateTime } from "@/lib/datetime";
import { linkifyText } from "@/lib/linkify";
import { splitByMatch } from "@/lib/highlight-match";
import { mediaLabel } from "@/lib/whatsapp/message-preview";
import { quoteAuthor, quoteText } from "@/lib/whatsapp/reply-quote";
import type { WhatsAppDeliveryStatus, WhatsAppDirection } from "@prisma/client";

export type MessageData = {
  id: string;
  /** Id de Meta: sin él no se puede citar el mensaje. */
  waMessageId: string | null;
  /** v240: id de Meta del mensaje que este cita ("Responder"). */
  replyToWaId?: string | null;
  direction: WhatsAppDirection;
  body: string | null;
  viaTemplate: boolean;
  templateName: string | null;
  sentByBot: boolean;
  sentViaApp: boolean;
  createdAt: Date;
  sentByName: string | null;
  media: MediaInfo | null;
  /** v237: lo que avisó Meta después del envío. Null = todavía nada (o mensaje anterior a v237). */
  deliveryStatus?: WhatsAppDeliveryStatus | null;
  deliveryError?: string | null;
};

const DELIVERY_LABEL: Record<Exclude<WhatsAppDeliveryStatus, "failed">, string> = {
  sent: "✓ Enviado",
  delivered: "✓✓ Entregado",
  read: "✓✓ Leído",
};

type MediaInfo = {
  storageKey: string;
  mimeType: string;
  kind: string;
  fileName?: string | null;
  deletedAt?: Date | null;
};

/** id del elemento de cada mensaje, para ir al citado o a un resultado del buscador. */
export const messageElementId = (id: string) => `wa-msg-${id}`;

/** Lleva al mensaje en el hilo y lo marca un momento. Solo en el navegador. */
export function scrollToMessage(id: string) {
  const el = document.getElementById(messageElementId(id));
  if (!el) return;
  el.scrollIntoView({ behavior: "smooth", block: "center" });
  el.animate([{ opacity: 0.35 }, { opacity: 1 }], { duration: 700, iterations: 2 });
}

export function MessageBubble({
  message,
  highlightQuery,
  quoted,
  onReply,
  onQuoteClick,
}: {
  message: MessageData;
  highlightQuery?: string;
  /** El mensaje citado, si está en el hilo. Solo se usa si `message.replyToWaId`. */
  quoted?: MessageData | null;
  /** Sin esto no se muestra «Responder» (ventana cerrada o mensaje sin id de Meta). */
  onReply?: () => void;
  onQuoteClick?: (quoted: MessageData) => void;
}) {
  const out = message.direction === "out";
  return (
    <div id={messageElementId(message.id)} className={`flex flex-col ${out ? "items-end" : "items-start"}`}>
      <div
        className={`max-w-[80%] rounded-2xl px-3.5 py-2.5 text-sm ${
          out ? "bg-foreground text-background" : "bg-foreground/[0.06]"
        }`}
      >
        {message.replyToWaId ? (
          quoted ? (
            <button
              type="button"
              onClick={() => onQuoteClick?.(quoted)}
              className="mb-1.5 block w-full rounded-md border-l-4 border-current/40 bg-current/10 px-2 py-1 text-left text-xs"
            >
              <span className="block font-medium opacity-80">{quoteAuthor(quoted)}</span>
              <span className="line-clamp-2 break-words opacity-70">{quoteText(quoted)}</span>
            </button>
          ) : (
            <p className="mb-1.5 rounded-md border-l-4 border-current/40 bg-current/10 px-2 py-1 text-xs opacity-70">
              ↩ Respuesta a un mensaje que no está en Andes
            </p>
          )
        ) : null}
        {message.media ? <MediaPreview media={message.media} /> : null}
        {message.body ? (
          <p className="whitespace-pre-wrap break-words">
            {linkifyText(message.body).map((segment, i) =>
              segment.type === "link" ? (
                <a
                  key={i}
                  href={segment.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline underline-offset-2"
                >
                  {segment.label}
                </a>
              ) : highlightQuery ? (
                <span key={i}>
                  {splitByMatch(segment.text, highlightQuery).map((part, j) =>
                    part.match ? (
                      <mark key={j} className="rounded bg-yellow-300/80 text-black dark:bg-yellow-500/50 dark:text-inherit">
                        {part.text}
                      </mark>
                    ) : (
                      part.text
                    ),
                  )}
                </span>
              ) : (
                <span key={i}>{segment.text}</span>
              ),
            )}
          </p>
        ) : null}
        {message.viaTemplate ? (
          <p className={`mt-1 text-xs ${out ? "text-background/70" : "text-foreground/50"}`}>
            Plantilla: {message.templateName}
          </p>
        ) : null}
      </div>
      {out && message.deliveryStatus === "failed" ? (
        <p className="mt-1 max-w-[80%] rounded-lg bg-red-500/10 px-2.5 py-1.5 text-xs text-red-700 dark:text-red-300">
          ⚠ No le llegó al cliente. Motivo de WhatsApp: {message.deliveryError ?? "sin detalle"}
        </p>
      ) : null}
      <span className="mt-1 flex flex-wrap items-center gap-x-1 px-1 text-xs text-foreground/40">
        <span>
        {formatDateTime(message.createdAt)}
        {out && message.sentByBot
          ? " · 🤖 Bot"
          : out && message.sentViaApp
            ? " · 📱 WhatsApp"
            : out && message.sentByName
              ? ` · ${message.sentByName}`
              : ""}
        {out && message.deliveryStatus && message.deliveryStatus !== "failed"
          ? ` · ${DELIVERY_LABEL[message.deliveryStatus]}`
          : ""}
        </span>
        {onReply ? (
          <button
            type="button"
            onClick={onReply}
            className="-my-1 rounded px-1.5 py-1 font-medium text-foreground/55 hover:bg-foreground/5 hover:text-foreground"
          >
            ↩ Responder
          </button>
        ) : null}
      </span>
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  image: "foto",
  sticker: "sticker",
  audio: "audio",
  video: "video",
  document: "documento",
};

function MediaPreview({ media }: { media: MediaInfo }) {
  if (media.deletedAt) {
    return (
      <p className="mb-1.5 rounded-lg border border-current/20 px-2.5 py-1.5 text-xs opacity-70">
        🗑 Adjunto eliminado ({KIND_LABEL[media.kind] ?? "archivo"}) para liberar espacio
      </p>
    );
  }
  const href = `/api/media?key=${encodeURIComponent(media.storageKey)}`;
  if (media.kind === "image" || media.kind === "sticker") {
    // eslint-disable-next-line @next/next/no-img-element -- viene de storage propio, no de un dominio externo optimizable
    return <img src={href} alt="Adjunto" className="mb-1.5 max-h-64 rounded-lg" />;
  }
  if (media.kind === "audio") {
    return (
      <audio controls preload="none" src={href} className="mb-1.5 h-10 max-w-full">
        Tu navegador no puede reproducir este audio.
      </audio>
    );
  }
  if (media.kind === "video") {
    return (
      <video controls preload="none" src={href} className="mb-1.5 max-h-64 max-w-full rounded-lg">
        Tu navegador no puede reproducir este video.
      </video>
    );
  }
  if (media.kind === "document" && media.mimeType === "application/pdf") {
    return (
      <div className="mb-1.5">
        <iframe src={href} title="Adjunto PDF" className="h-64 w-full rounded-lg border border-foreground/10" />
        {media.fileName ? <p className="mt-1 truncate text-xs opacity-70">{media.fileName}</p> : null}
        <a href={href} target="_blank" rel="noreferrer" className="mt-1 block text-xs underline">
          Abrir en una pestaña nueva ↗
        </a>
      </div>
    );
  }
  return (
    <a
      href={`${href}&download=1${media.fileName ? `&name=${encodeURIComponent(media.fileName)}` : ""}`}
      className="mb-1.5 block break-words text-sm underline"
    >
      {mediaLabel(media)}
      {media.fileName ? ` · ${media.fileName}` : ""} ↓
    </a>
  );
}
