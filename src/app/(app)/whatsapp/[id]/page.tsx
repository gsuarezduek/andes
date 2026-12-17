import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { after } from "next/server";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { prisma } from "@/lib/prisma";
import {
  chatAlerts,
  getConversation,
  inquiryPickupAt,
  isSessionWindowOpen,
  markConversationRead,
  autoLinkRentalIfUnambiguous,
} from "@/lib/whatsapp/conversations";
import { owesReply } from "@/lib/whatsapp/triage";
import { getRentalPickerOptions } from "@/lib/cash";
import { getQuickReplySetup, NO_QUICK_REPLIES } from "@/lib/whatsapp/quick-replies";
import { ButtonLink } from "@/components/ui/button";
import { AutoRefresh } from "@/components/auto-refresh";
import { getBuildId } from "@/lib/build-id";
import { ConversationThread } from "@/components/whatsapp/conversation-thread";
import { CustomerInfoForm } from "@/components/whatsapp/customer-info-form";
import { BotToggle } from "@/components/whatsapp/bot-toggle";
import { PinToggle } from "@/components/whatsapp/pin-toggle";
import { MarkAnsweredButton } from "@/components/whatsapp/mark-answered-button";
import { ChatRentalCard, OtherRentals, todayLabel } from "@/components/whatsapp/chat-rental-card";
import { ChatLabelsPanel } from "@/components/whatsapp/chat-labels-panel";
import { findAccountContact, linkAccountContact } from "@/lib/whatsapp/account-contacts";
import { ChatNotes } from "@/components/whatsapp/chat-notes";
import { InquiryPanel } from "@/components/whatsapp/inquiry-panel";
import { inquiryData } from "@/lib/whatsapp/inquiries";
import { getInquiryFleet } from "@/lib/whatsapp/inquiry-fleet";
import { getChatRentals } from "@/lib/whatsapp/chat-rentals";
import { RentalLinkPicker } from "@/components/whatsapp/rental-link-picker";
import { ChatSearch } from "@/components/whatsapp/chat-search";

const PANEL = "flex flex-col gap-3 rounded-xl border border-foreground/10 p-4";
const PANEL_TITLE = "text-sm font-semibold";

export const metadata: Metadata = { title: "WhatsApp — Andes" };

export default async function ConversationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  /** v250: desde el buscador de la bandeja, lo buscado y el mensaje que coincidió. */
  searchParams: Promise<{ q?: string | string[]; m?: string | string[] }>;
}) {
  const user = await requireUser();
  const { id } = await params;
  const { q: searchQuery, m: focusMessageId } = await searchParams;

  const found = await getConversation(id);
  if (!found) notFound();
  // Teléfono cargado en un proveedor o asociado de Caja: chat interno y link a su cuenta (v241).
  const accountContact = await findAccountContact(found.phoneE164);
  const conversation = await linkAccountContact(found, accountContact);

  // Fire-and-forget: no bloquea el render, y no hace falta esperar a
  // confirmarlo para mostrar la página.
  after(() => markConversationRead(id).catch(() => {}));
  // Backfill: si esta conversación es de antes de tener auto-vínculo (o el
  // mensaje que lo hubiera disparado ya pasó), lo resuelve al abrirla —
  // mismo criterio "no ambiguo" que en el webhook.
  if (!conversation.rental) {
    after(() => autoLinkRentalIfUnambiguous(id, conversation.phoneE164).catch(() => {}));
  }

  const windowOpen = isSessionWindowOpen(conversation.lastInboundAt);

  const inquiry = conversation.inquiries.find((i) => !i.wonAt && !i.lostAt) ?? conversation.inquiries[0] ?? null;
  const inquiryOpen = inquiry != null && !inquiry.wonAt && !inquiry.lostAt;

  const [fleet, chatRentals, rentalOptions, approvedTemplates, botConfig, quickReplies] = await Promise.all([
    inquiryOpen ? getInquiryFleet(inquiryData(inquiry)) : Promise.resolve(null),
    getChatRentals(conversation),
    conversation.rental ? Promise.resolve([]) : getRentalPickerOptions(),
    windowOpen
      ? Promise.resolve([])
      : prisma.whatsAppTemplate.findMany({
          where: { status: "APPROVED" },
          orderBy: { name: "asc" },
          select: { id: true, name: true, language: true, variableCount: true },
        }),
    prisma.whatsAppBotConfig.findUnique({ where: { id: 1 }, select: { enabled: true, urgentHours: true } }),
    windowOpen ? getQuickReplySetup(conversation.id, user.role) : Promise.resolve(NO_QUICK_REPLIES),
  ]);

  const [current, ...otherRentals] = chatRentals;
  const today = chatRentals.find((r) => r.today)?.today ?? null;
  const now = new Date();
  const nextPickup = chatRentals
    .filter((r) => r.status === "reserved" && r.startAt >= now)
    .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())[0]?.startAt;
  const owes = owesReply(conversation, now);
  const chatName = conversation.customer?.name || conversation.phoneE164;
  const alerts = chatAlerts(conversation, {
    now,
    pickupAt: nextPickup ?? (inquiryOpen ? inquiryPickupAt(inquiry) : null),
    urgentHours: botConfig?.urgentHours ?? 12,
    owesReply: owes,
  });

  const inquirySection = inquiry ? (
    <section className={PANEL}>
      <h2 className={PANEL_TITLE}>Consulta</h2>
      <InquiryPanel
        conversationId={conversation.id}
        inquiry={{
          id: inquiry.id,
          data: inquiryData(inquiry),
          wonAt: inquiry.wonAt,
          rentalId: inquiry.rentalId,
          lostAt: inquiry.lostAt,
          lostReason: inquiry.lostReason,
          lostNote: inquiry.lostNote,
          lostByName: inquiry.lostByName,
        }}
        fleet={fleet}
      />
    </section>
  ) : null;

  // Buscador y etiquetas arriba de todo: en la compu la barra queda fija y se ven sin scroll.
  const side = (
    <aside className="flex flex-col gap-4 lg:sticky lg:top-36 lg:max-h-[calc(100dvh-10rem)] lg:self-start lg:overflow-y-auto">
      <section className={PANEL} aria-label="Buscar en este chat">
        <ChatSearch
          key={`${conversation.id}:${typeof focusMessageId === "string" ? focusMessageId : ""}`}
          initialQuery={typeof searchQuery === "string" ? searchQuery : undefined}
          focusMessageId={typeof focusMessageId === "string" ? focusMessageId : undefined}
          messages={conversation.messages.map((m) => ({
            id: m.id,
            direction: m.direction,
            body: m.body,
            fileName: m.media?.fileName ?? null,
            createdAt: m.createdAt,
            sentByName: m.sentByName,
            sentByBot: m.sentByBot,
            sentViaApp: m.sentViaApp,
          }))}
        />
      </section>
      <section className={PANEL} aria-label="Etiquetas">
        <ChatLabelsPanel
          conversationId={conversation.id}
          labels={{
            status: conversation.status,
            statusManual: conversation.statusManual,
            alerts,
            category: conversation.category,
            categoryManual: conversation.categoryManual,
            source: conversation.source,
            sourceManual: conversation.sourceManual,
          }}
          account={
            accountContact
              ? {
                  label: accountContact.ownership === "associate" ? "Asociado" : "Proveedor",
                  name: accountContact.name,
                  // La página de un asociado es solo para admin.
                  href: accountContact.ownership === "provider" || hasAdminAccess(user.role) ? accountContact.href : null,
                }
              : null
          }
        />
      </section>
      <section className={PANEL}>
        <h2 className={PANEL_TITLE}>Reserva</h2>
        {current ? (
          <>
            <ChatRentalCard
              conversationId={conversation.id}
              rental={current}
              phoneE164={conversation.phoneE164}
              windowOpen={windowOpen}
            />
            <OtherRentals conversationId={conversation.id} rentals={otherRentals} />
          </>
        ) : (
          <p className="text-sm text-foreground/60">Este teléfono no figura en ninguna reserva.</p>
        )}
        {!conversation.rental ? <RentalLinkPicker conversationId={conversation.id} options={rentalOptions} /> : null}
      </section>
      {inquirySection}
      {conversation.notes.length > 0 ? (
        <section className={PANEL}>
          <h2 className={PANEL_TITLE}>Notas internas</h2>
          <ChatNotes notes={conversation.notes} />
        </section>
      ) : null}
      {conversation.customer ? (
        <section className={PANEL}>
          <h2 className={PANEL_TITLE}>Cliente</h2>
          <CustomerInfoForm
            customerId={conversation.customer.id}
            conversationId={conversation.id}
            name={conversation.customer.name}
            email={conversation.customer.email}
          />
        </section>
      ) : null}
    </aside>
  );

  return (
    <div className="flex flex-col gap-4">
      <AutoRefresh intervalMs={8000} buildId={getBuildId()} />
      {/* Fija debajo de la barra de Andes (v185): en un chat largo, volver y el nombre quedan a mano. */}
      <div className="sticky top-16 z-20 -mx-4 -mt-6 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-foreground/10 bg-background/95 px-4 py-2 backdrop-blur">
        <div className="flex min-w-0 flex-1 basis-56 items-center gap-2">
          <ButtonLink
            href="/whatsapp"
            variant="secondary"
            aria-label="Volver a las conversaciones"
            className="h-9 shrink-0 whitespace-nowrap px-3 text-xs"
          >
            ←<span className="hidden sm:inline">Conversaciones</span>
          </ButtonLink>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-bold tracking-tight" title={chatName}>
              {chatName}
            </h1>
            <p className="truncate text-xs text-foreground/60">{conversation.phoneE164}</p>
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-1">
          {owes && conversation.lastInboundAt ? (
            <MarkAnsweredButton conversationId={conversation.id} lastInboundAt={conversation.lastInboundAt} />
          ) : null}
          <PinToggle conversationId={conversation.id} pinned={conversation.pinnedAt != null} className="p-2" />
          <BotToggle
            conversationId={conversation.id}
            delegated={conversation.botEnabled && conversation.botDelegatedAt != null}
            autoActive={(botConfig?.enabled ?? false) && conversation.botEnabled}
          />
        </div>
      </div>

      {/* En la compu, la ficha queda fija a la derecha; en el celular va arriba del hilo. */}
      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="lg:order-2">{side}</div>
        <div className="min-w-0">
          <ConversationThread
            conversationId={conversation.id}
            messages={conversation.messages}
            windowOpen={windowOpen}
            templates={approvedTemplates}
            quickReplies={quickReplies}
            searchable={false}
            notice={
              conversation.alertAt || today ? (
                <div className="flex flex-col gap-2 text-sm font-medium">
                  {conversation.alertAt ? (
                    <p className="rounded-lg bg-red-500/10 px-3 py-2 text-red-700 dark:text-red-400">
                      ⚠ Escribió «{conversation.alertTerm}». Contestá con cuidado.
                    </p>
                  ) : null}
                  {today ? (
                    <p className="rounded-lg bg-amber-500/15 px-3 py-2 text-amber-800 dark:text-amber-300">
                      {todayLabel(today)}
                    </p>
                  ) : null}
                </div>
              ) : null
            }
          />
        </div>
      </div>
    </div>
  );
}
