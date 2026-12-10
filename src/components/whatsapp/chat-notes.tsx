import { formatDateTime } from "@/lib/datetime";

/** Notas internas del chat (v175): lo que dejó el sistema, por ejemplo lo leído de un comprobante. No las ve el cliente. */
export function ChatNotes({ notes }: { notes: { id: string; text: string; createdByName: string; createdAt: Date }[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {notes.map((n) => (
        <li key={n.id} className="rounded-lg bg-foreground/[0.04] px-3 py-2 text-sm">
          <p className="whitespace-pre-wrap">{n.text}</p>
          <p className="mt-1 text-xs text-foreground/50">
            {n.createdByName} · {formatDateTime(n.createdAt)}
          </p>
        </li>
      ))}
    </ul>
  );
}
