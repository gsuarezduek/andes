import type { Metadata } from "next";
import Link from "next/link";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth-helpers";
import { hasAdminAccess } from "@/lib/user-permissions";
import { prisma } from "@/lib/prisma";
import type { WhatsAppCategory } from "@prisma/client";
import { countInactiveConversations, listConversations, listJobAttachments } from "@/lib/whatsapp/conversations";
import { INACTIVE_DAYS } from "@/lib/whatsapp/triage";
import { CATEGORIES, parseCategory } from "@/lib/whatsapp/categories";
import { inboxSettings } from "@/lib/whatsapp/inbox-settings";
import { InboxSettingsPanel } from "@/components/whatsapp-bot/inbox-settings-panel";
import { MAX_DOCUMENTS } from "@/lib/whatsapp/bot/documents";
import { ConversationList } from "@/components/whatsapp/conversation-list";
import { ChatSortSelect } from "@/components/whatsapp/chat-sort-select";
import { CHAT_SORT_COOKIE, parseChatSort } from "@/lib/whatsapp/list-sort";
import { AutoRefresh } from "@/components/auto-refresh";
import { GlobalBotToggle } from "@/components/whatsapp-bot/global-bot-toggle";
import { scheduleShortLabel } from "@/lib/whatsapp/bot/schedule";
import { BotTrainingPanel } from "@/components/whatsapp-bot/bot-training-panel";
import { BotSettingsTabs } from "@/components/whatsapp-bot/bot-settings-tabs";
import { PersonalityForm } from "@/components/whatsapp-bot/personality-form";
import { PoliciesEditor } from "@/components/whatsapp-bot/policies-editor";
import { SecurityForm } from "@/components/whatsapp-bot/security-form";
import { StatesPanel } from "@/components/whatsapp-bot/states-panel";
import { ExamplesEditor } from "@/components/whatsapp-bot/examples-editor";
import { DocumentsPanel } from "@/components/whatsapp-bot/documents-panel";
import { QualityPanel } from "@/components/whatsapp-bot/quality-panel";
import { Playground } from "@/components/whatsapp-bot/playground";

export const metadata: Metadata = { title: "WhatsApp — Andes" };

type FilterValue =
  | "all"
  | "alert"
  | "confirm"
  | "transfer"
  | "unread"
  | "confirmed"
  | "followup"
  | "open"
  | "waiting"
  | "jobs"
  | "archived";

const FILTER_TABS: { value: FilterValue; label: string; activeClass: string }[] = [
  { value: "all", label: "Todas", activeClass: "bg-foreground/10 text-foreground" },
  { value: "alert", label: "⚠ Alertas", activeClass: "bg-red-500/15 text-red-700 dark:text-red-400" },
  { value: "confirm", label: "A confirmar", activeClass: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400" },
  { value: "transfer", label: "Transferidos", activeClass: "bg-red-500/15 text-red-700 dark:text-red-400" },
  { value: "unread", label: "No leídas", activeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  { value: "confirmed", label: "Confirmado", activeClass: "bg-violet-500/15 text-violet-700 dark:text-violet-400" },
  { value: "followup", label: "Hacer seguimiento", activeClass: "bg-blue-500/15 text-blue-700 dark:text-blue-400" },
  // "open" sigue en la URL (el aviso del Inicio linkea a /whatsapp?filter=open).
  { value: "open", label: "Por responder", activeClass: "bg-blue-500/15 text-blue-700 dark:text-blue-400" },
  { value: "waiting", label: "Esperando al cliente", activeClass: "bg-foreground/10 text-foreground" },
  { value: "jobs", label: "Postulaciones", activeClass: "bg-orange-500/15 text-orange-700 dark:text-orange-400" },
  { value: "archived", label: "Cerradas", activeClass: "bg-foreground/10 text-foreground" },
];

function listHref(filter: FilterValue, category: WhatsAppCategory | null): string {
  const params = new URLSearchParams();
  if (filter !== "all") params.set("filter", filter);
  if (category) params.set("cat", category);
  const query = params.toString();
  return query ? `/whatsapp?${query}` : "/whatsapp";
}

function FilterTabs({
  counts,
  active,
  category,
  categoryCounts,
}: {
  counts: Record<FilterValue, number>;
  active: FilterValue;
  category: WhatsAppCategory | null;
  categoryCounts: Map<WhatsAppCategory, number>;
}) {
  const chip = "shrink-0 whitespace-nowrap rounded-full px-3 py-1 font-medium transition-colors";
  return (
    <div className="flex flex-col gap-2">
      <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 text-sm sm:mx-0 sm:flex-wrap sm:px-0">
        {FILTER_TABS.map((tab) => (
          <Link
            key={tab.value}
            href={listHref(tab.value, tab.value === "jobs" ? null : category)}
            className={`${chip} ${
              active === tab.value
                ? tab.activeClass
                : tab.value === "alert" && counts.alert > 0
                  ? "text-red-600 hover:bg-red-500/10 dark:text-red-400"
                  : "text-foreground/60 hover:bg-foreground/5"
            }`}
          >
            {tab.label} ({counts[tab.value]})
          </Link>
        ))}
      </div>
      {active !== "jobs" ? (
        <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 text-xs sm:mx-0 sm:flex-wrap sm:px-0">
          <span className="text-foreground/50">Tema:</span>
          {CATEGORIES.filter((c) => c.value !== "job").map((c) => (
            <Link
              key={c.value}
              href={listHref(active, category === c.value ? null : c.value)}
              title={c.label}
              className={`${chip} border ${
                category === c.value
                  ? "border-foreground bg-foreground text-background"
                  : "border-foreground/15 text-foreground/60 hover:bg-foreground/5"
              }`}
            >
              {c.short} ({categoryCounts.get(c.value) ?? 0})
            </Link>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const EMPTY_STATE_LABEL: Record<FilterValue, string> = {
  all: "",
  alert: "No hay mensajes con palabras sensibles sin atender.",
  open: "No hay conversaciones esperando una respuesta nuestra.",
  waiting: "No hay conversaciones esperando al cliente.",
  jobs: "No hay postulaciones laborales.",
  confirm: "No hay conversaciones en \"A confirmar\".",
  transfer: "No hay conversaciones transferidas.",
  unread: "No hay conversaciones no leídas.",
  confirmed: "No hay conversaciones marcadas \"Confirmado\".",
  followup: "No hay conversaciones en \"Hacer seguimiento\".",
  archived: "No hay conversaciones cerradas.",
};

export default async function WhatsAppPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; cat?: string }>;
}) {
  const user = await requireUser();
  const { filter, cat } = await searchParams;
  const active: FilterValue = FILTER_TABS.find((t) => t.value === filter)?.value ?? "all";
  const category = active === "jobs" ? null : parseCategory(cat);
  const sort = parseChatSort((await cookies()).get(CHAT_SORT_COOKIE)?.value);

  // Bot de IA y entrenamiento: visible para cualquier empleado, no solo admin
  // — es entrenamiento en equipo, no una función administrativa.
  const botConfig = await prisma.whatsAppBotConfig.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  const [allConversations, botDocuments, botEscalations, inactiveCount] = await Promise.all([
    listConversations(botConfig, sort),
    prisma.whatsAppBotDocument.findMany({
      orderBy: { createdAt: "desc" },
      select: { id: true, fileName: true, sizeBytes: true, truncated: true, summarized: true, createdAt: true },
    }),
    prisma.whatsAppBotEscalation.findMany({
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        conversation: { select: { id: true, phoneE164: true, customer: { select: { name: true } } } },
      },
    }),
    countInactiveConversations(),
  ]);
  const archived = allConversations.filter((c) => c.archivedAt != null);
  // Los CV van en su propia bandeja, fuera de la comercial.
  const jobs = allConversations.filter((c) => c.archivedAt == null && c.category === "job");
  const inbox = allConversations.filter((c) => c.archivedAt == null && c.category !== "job");
  const inFilter = (value: FilterValue) => {
    if (value === "archived") return archived;
    if (value === "jobs") return jobs;
    if (value === "all") return inbox;
    if (value === "alert") return inbox.filter((c) => c.alertAt != null);
    if (value === "open") return inbox.filter((c) => c.owesReply);
    if (value === "waiting") return inbox.filter((c) => c.awaitsClient);
    return inbox.filter((c) => c.state === value);
  };
  const counts = Object.fromEntries(FILTER_TABS.map((t) => [t.value, inFilter(t.value).length])) as Record<
    FilterValue,
    number
  >;
  const inState = inFilter(active);
  const categoryCounts = new Map<WhatsAppCategory, number>();
  for (const c of inState) if (c.category) categoryCounts.set(c.category, (categoryCounts.get(c.category) ?? 0) + 1);
  const conversations = category ? inState.filter((c) => c.category === category) : inState;
  const jobAttachments = active === "jobs" ? await listJobAttachments(jobs.map((c) => c.id)) : [];
  const filters = <FilterTabs counts={counts} active={active} category={category} categoryCounts={categoryCounts} />;

  return (
    <div className="flex flex-col gap-5">
      <AutoRefresh intervalMs={15000} />
      <BotTrainingPanel
        title={
          <div>
            <h1 className="text-2xl font-bold tracking-tight">WhatsApp</h1>
            <p className="text-sm text-foreground/60">
              Conversaciones con clientes.
              {hasAdminAccess(user.role) ? (
                <>
                  {" "}
                  <Link href="/whatsapp/metricas" className="whitespace-nowrap font-medium underline underline-offset-2">
                    Ver métricas
                  </Link>
                </>
              ) : null}
            </p>
          </div>
        }
        globalToggle={<GlobalBotToggle enabled={botConfig.enabled} schedule={scheduleShortLabel(botConfig)} />}
      >
        <BotSettingsTabs
          personality={
            <PersonalityForm
              enabled={botConfig.enabled}
              onlyNewConversations={botConfig.onlyNewConversations}
              trainingPhones={botConfig.trainingPhones as string[]}
              prompt={botConfig.prompt}
              model={botConfig.model}
              scheduleEnabled={botConfig.scheduleEnabled}
              scheduleFromHour={botConfig.scheduleFromHour}
              scheduleToHour={botConfig.scheduleToHour}
              bookingLinkMinutes={botConfig.bookingLinkMinutes}
            />
          }
          policies={<PoliciesEditor policies={botConfig.policies as { topic: string; text: string }[]} />}
          security={
            <SecurityForm
              blockedWords={botConfig.blockedWords as string[]}
              escalationWords={botConfig.escalationWords as string[]}
              handoffMessage={botConfig.handoffMessage}
            />
          }
          states={<StatesPanel followUpStaleDays={botConfig.followUpStaleDays} />}
          examples={<ExamplesEditor examples={botConfig.examples as { question: string; answer: string }[]} />}
          inbox={
            <InboxSettingsPanel
              config={inboxSettings(botConfig)}
              inactiveCount={inactiveCount}
              canAutoClose={hasAdminAccess(user.role)}
            />
          }
          documents={<DocumentsPanel documents={botDocuments} maxDocuments={MAX_DOCUMENTS} />}
          quality={<QualityPanel escalations={botEscalations} />}
          playground={<Playground />}
        />
      </BotTrainingPanel>

      {active === "open" ? (
        <p className="text-sm text-foreground/60">
          El último mensaje es del cliente, de los últimos {INACTIVE_DAYS} días: le debemos una respuesta. Contestá, marcala
          como leída si no hace falta responder, o cerrala.
        </p>
      ) : active === "waiting" ? (
        <p className="text-sm text-foreground/60">
          El último mensaje es nuestro (del equipo o del bot). No suman en el Inicio: si el cliente contesta, pasan a Por
          responder.
        </p>
      ) : null}
      {conversations.length === 0 ? (
        <>
          {filters}
          <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
            {category
              ? "No hay conversaciones de este tema en esta vista."
              : active === "all"
              ? "Todavía no llegó ningún mensaje. Si ya conectaste la cuenta en Configuración → WhatsApp, esperá a que un cliente escriba, o revisá que el webhook esté dado de alta en Chakra."
              : EMPTY_STATE_LABEL[active]}
          </p>
        </>
      ) : (
        <ConversationList
          key={`${active}-${category ?? ""}`}
          archivedView={active === "archived"}
          openView={active === "open"}
          conversations={conversations}
          filters={filters}
          sortControl={<ChatSortSelect sort={sort} />}
          jobAttachments={active === "jobs" ? jobAttachments : undefined}
          globalBotEnabled={botConfig.enabled}
          followUpStaleDays={botConfig.followUpStaleDays}
        />
      )}
    </div>
  );
}
