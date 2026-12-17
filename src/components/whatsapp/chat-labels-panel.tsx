"use client";

import Link from "next/link";
import { useOptimistic, useState, useTransition } from "react";
import type { WhatsAppCategory, WhatsAppChatStatus, WhatsAppSource } from "@prisma/client";
import { toneClasses } from "@/components/ui/badge";
import { FormError } from "@/components/ui/fields";
import {
  ALERTS,
  CATEGORIES,
  DIRECT_SOURCE_LABEL,
  INTERNAL_CHAT_HELP,
  NO_TOPIC,
  SOURCES,
  STATUSES,
  isInternalChat,
} from "@/lib/whatsapp/categories";
import { URGENT_REASON_LABEL, hasAlert, type AlertKey, type ChatAlerts } from "@/lib/whatsapp/labels";
import { setConversationStatus, setSource, tagConversations, toggleConversationAlert } from "@/app/(app)/whatsapp/actions";

const pill = "rounded-full px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-60";
const idle = "bg-foreground/5 text-foreground/55 hover:bg-foreground/10";
const select =
  "h-9 w-full rounded-lg border border-foreground/15 bg-background px-2 text-sm outline-none focus:border-foreground/40 disabled:opacity-60";

type Labels = {
  status: WhatsAppChatStatus;
  statusManual: boolean;
  alerts: ChatAlerts;
  category: WhatsAppCategory | null;
  categoryManual: boolean;
  source: WhatsAppSource | null;
  sourceManual: boolean;
};

type Patch = Partial<Labels>;

const NO_ALERTS: ChatAlerts = { transfer: false, followUp: false, urgent: null };

/**
 * Etiquetas del chat en la barra fija (v175): estado (uno solo), alertas
 * (combinables), tema y fuente. Las reglas automáticas y la IA las ponen; acá
 * se corrigen a mano. Cambia en pantalla al instante (`useOptimistic`) y se
 * confirma con la acción del servidor. Un chat interno (Equipo o Proveedor a
 * mano, v231) no muestra estado ni alertas: no tiene.
 */
/** Cuenta de Caja con este teléfono (v241); `href` null si el usuario no puede abrirla. */
type AccountLink = { label: string; name: string; href: string | null };

export function ChatLabelsPanel({
  conversationId,
  labels,
  account = null,
}: {
  conversationId: string;
  labels: Labels;
  account?: AccountLink | null;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const [view, apply] = useOptimistic(labels, (current: Labels, patch: Patch) => ({ ...current, ...patch }));

  function run(patch: Patch, action: () => Promise<{ error?: string }>) {
    setError(undefined);
    start(async () => {
      apply(patch);
      const result = await action();
      if (result.error) setError(result.error);
    });
  }

  function toggleAlert(key: AlertKey) {
    const on = !hasAlert(view.alerts, key);
    const alerts: ChatAlerts =
      key === "urgent" ? { ...view.alerts, urgent: on ? "manual" : null } : { ...view.alerts, [key]: on };
    run({ alerts }, () => toggleConversationAlert(conversationId, key, on));
  }

  const internal = isInternalChat(view);

  return (
    <div className="flex flex-col gap-3">
      {account ? (
        <p className="text-xs text-foreground/60">
          {account.label} en Caja:{" "}
          {account.href ? (
            <Link href={account.href} className="font-medium text-foreground underline underline-offset-2">
              {account.name}
            </Link>
          ) : (
            <span className="font-medium text-foreground">{account.name}</span>
          )}
        </p>
      ) : null}
      {internal ? (
        <p className="rounded-lg bg-foreground/5 px-3 py-2 text-xs text-foreground/60">
          {INTERNAL_CHAT_HELP}
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-1.5">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xs font-medium text-foreground/60">Estado</span>
              {view.statusManual ? (
                <button
                  type="button"
                  disabled={pending}
                  onClick={() => run({ statusManual: false }, () => setConversationStatus([conversationId], null))}
                  className="text-xs text-foreground/50 underline underline-offset-2 hover:text-foreground"
                  title="Elegido a mano: las reglas automáticas no lo cambian"
                >
                  A mano · volver a automático
                </button>
              ) : (
                <span className="text-xs text-foreground/40">Automático</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Estado del chat">
              {STATUSES.map((s) => {
                const active = view.status === s.value;
                return (
                  <button
                    key={s.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    title={s.hint}
                    disabled={pending}
                    onClick={() =>
                      active ? undefined : run({ status: s.value, statusManual: true }, () => setConversationStatus([conversationId], s.value))
                    }
                    className={`${pill} ${active ? `${toneClasses[s.tone]} ring-1 ring-current` : idle}`}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-foreground/60">Alertas</span>
            <div className="flex flex-wrap gap-1.5">
              {ALERTS.map((a) => {
                const active = hasAlert(view.alerts, a.value);
                const reason = a.value === "urgent" && view.alerts.urgent ? ` · ${URGENT_REASON_LABEL[view.alerts.urgent]}` : "";
                return (
                  <button
                    key={a.value}
                    type="button"
                    aria-pressed={active}
                    title={a.hint}
                    disabled={pending}
                    onClick={() => toggleAlert(a.value)}
                    className={`${pill} ${active ? toneClasses[a.tone] : idle}`}
                  >
                    {active ? "✓ " : ""}
                    {a.label}
                    {reason}
                  </button>
                );
              })}
            </div>
          </div>
        </>
      )}

      <div className="grid grid-cols-2 gap-2">
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs font-medium text-foreground/60">
            Tema <span className="font-normal text-foreground/40">{view.categoryManual ? "· a mano" : "· IA"}</span>
          </span>
          <select
            aria-label="Tema"
            className={select}
            value={view.category ?? NO_TOPIC}
            disabled={pending}
            onChange={(e) => {
              const value = e.target.value;
              const auto = value === "auto";
              const category = value === NO_TOPIC ? null : (value as WhatsAppCategory);
              // Al pasar a interno se apagan las alertas (`setCategories`, v231).
              const internalNow = isInternalChat({ category, categoryManual: true });
              run(
                auto
                  ? { categoryManual: false }
                  : { category, categoryManual: true, ...(internalNow ? { alerts: NO_ALERTS } : {}) },
                () => tagConversations([conversationId], auto ? null : value),
              );
            }}
          >
            <option value={NO_TOPIC}>Sin tema</option>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
            {view.categoryManual ? <option value="auto">Que lo elija la IA</option> : null}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1">
          <span className="text-xs font-medium text-foreground/60">
            Fuente <span className="font-normal text-foreground/40">{view.sourceManual ? "· a mano" : "· automática"}</span>
          </span>
          <select
            aria-label="Fuente (cómo nos conoció)"
            className={select}
            value={view.source ?? ""}
            disabled={pending}
            onChange={(e) => {
              const value = e.target.value;
              run(
                value === "auto" ? { sourceManual: false } : { source: (value || null) as WhatsAppSource | null, sourceManual: true },
                () => setSource(conversationId, value),
              );
            }}
          >
            <option value="">{DIRECT_SOURCE_LABEL}</option>
            {SOURCES.map((s) => (
              <option key={s.value} value={s.value}>
                {s.label}
              </option>
            ))}
            {view.sourceManual ? <option value="auto">Volver a automática</option> : null}
          </select>
        </label>
      </div>
      <FormError>{error}</FormError>
    </div>
  );
}
