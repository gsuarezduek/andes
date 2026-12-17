import "server-only";
import { prisma } from "@/lib/prisma";
import type { HighlightPart } from "@/lib/highlight-match";
import { searchSnippet } from "@/lib/whatsapp/chat-search";
import { listConversations } from "@/lib/whatsapp/conversations";
import {
  INBOX_SEARCH_MIN,
  INBOX_SEARCH_PAGE,
  MESSAGE_SEARCH_MIN,
  escapeLike,
  phoneQuery,
} from "@/lib/whatsapp/inbox-search-query";

type Conversation = Awaited<ReturnType<typeof listConversations>>[number];

export type InboxSearchResult = {
  conversation: Conversation;
  /** El mensaje más nuevo que coincide; null si coincidió por nombre o teléfono. */
  messageId: string | null;
  /** Ese mensaje alrededor de la coincidencia, marcada. */
  snippet: HighlightPart[] | null;
};

type Hit = { id: string; message_id: string | null; body: string | null };

/**
 * v250: busca en todos los chats (abiertos, cerrados y postulaciones), sin
 * mirar la pestaña ni los filtros de la bandeja. Primero los que coinciden por
 * nombre o teléfono, después los que coinciden por un mensaje, del mensaje
 * más nuevo al más viejo (desde `MESSAGE_SEARCH_MIN` letras). Sin mayúsculas
 * ni tildes (`andes_search_fold`, con índice trigram sobre los mensajes). De a
 * `limit`; `hasMore` habilita «Ver más».
 */
export async function searchInbox(
  query: string,
  { offset = 0, limit = INBOX_SEARCH_PAGE }: { offset?: number; limit?: number } = {},
  config?: Parameters<typeof listConversations>[0],
): Promise<{ results: InboxSearchResult[]; hasMore: boolean }> {
  const q = query.trim();
  if (q.length < INBOX_SEARCH_MIN) return { results: [], hasMore: false };
  const like = `%${escapeLike(q)}%`;
  const phone = phoneQuery(q);
  const phoneLike = phone ? `%${phone.digits}%` : null;
  const phoneSuffix = phone?.suffix ? `%${phone.suffix}` : null;
  const inMessages = q.length >= MESSAGE_SEARCH_MIN;

  const hits = await prisma.$queryRaw<Hit[]>`
    WITH people AS (
      SELECT c.id, c.last_message_at AS at
      FROM whatsapp_conversations c
      LEFT JOIN customers cu ON cu.id = c.customer_id
      WHERE andes_search_fold(cu.name) LIKE andes_search_fold(${like})
        OR (${phoneLike}::text IS NOT NULL AND regexp_replace(c.phone_e164, '[^0-9]', '', 'g') LIKE ${phoneLike}::text)
        OR (${phoneSuffix}::text IS NOT NULL AND regexp_replace(c.phone_e164, '[^0-9]', '', 'g') LIKE ${phoneSuffix}::text)
    ),
    in_messages AS (
      SELECT DISTINCT ON (m.conversation_id) m.conversation_id AS id, m.id AS message_id, m.body, m.created_at AS at
      FROM whatsapp_messages m
      WHERE ${inMessages}::boolean
        AND andes_search_fold(m.body) LIKE andes_search_fold(${like})
        AND m.conversation_id NOT IN (SELECT id FROM people)
      ORDER BY m.conversation_id, m.created_at DESC
    )
    SELECT id, message_id, body FROM (
      SELECT id, NULL::text AS message_id, NULL::text AS body, 0 AS kind, at FROM people
      UNION ALL
      SELECT id, message_id, body, 1 AS kind, at FROM in_messages
    ) found
    ORDER BY kind, at DESC NULLS LAST, id
    LIMIT ${limit + 1} OFFSET ${offset}`;

  const page = hits.slice(0, limit);
  if (page.length === 0) return { results: [], hasMore: false };
  const rows = await listConversations(config, "recent", { ids: page.map((h) => h.id) });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const results = page.flatMap((hit): InboxSearchResult[] => {
    const conversation = byId.get(hit.id);
    if (!conversation) return [];
    const snippet = hit.body
      ? (searchSnippet(hit.body, q) ?? [{ text: hit.body.replace(/\s+/g, " ").slice(0, 130), match: false }])
      : null;
    return [{ conversation, messageId: hit.message_id, snippet }];
  });
  return { results, hasMore: hits.length > limit };
}
