import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import Link from "next/link";
import { cookies } from "next/headers";
import { requireUser } from "@/lib/auth-helpers";
import { getTemplateContext } from "@/lib/whatsapp/template-values";
import { KmPackWebAlert } from "@/components/settings/km-pack-web-alert";
import { hasAdminAccess } from "@/lib/user-permissions";
import { prisma } from "@/lib/prisma";
import type { WhatsAppCategory, WhatsAppChatStatus, WhatsAppSource } from "@prisma/client";
import {
  countInactiveConversations,
  listInbox,
  listJobAttachments,
  withListDetails,
  type InboxRow,
} from "@/lib/whatsapp/conversations";
import { OWES_REPLY_HELP } from "@/lib/whatsapp/triage";
import {
  ALERTS,
  CATEGORIES,
  SOURCES,
  STATUSES,
  isInternalChat,
  parseAlert,
  parseCategory,
  parseStatus,
} from "@/lib/whatsapp/categories";
import { hasAlert, type AlertKey } from "@/lib/whatsapp/labels";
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

type FilterValue = "all" | "open" | "waiting" | "unread" | "jobs" | "archived";

const FILTER_TABS: { value: FilterValue; label: string; activeClass: string; hint?: string }[] = [
  { value: "all", label: "Todas", activeClass: "bg-foreground/10 text-foreground" },
  // "open" sigue en la URL (el aviso del Inicio linkea a /whatsapp?filter=open).
  {
    value: "open",
    label: "Por responder",
    activeClass: "bg-blue-500/15 text-blue-700 dark:text-blue-400",
    hint: OWES_REPLY_HELP,
  },
  { value: "waiting", label: "Esperando al cliente", activeClass: "bg-foreground/10 text-foreground" },
  { value: "unread", label: "No leídas", activeClass: "bg-amber-500/15 text-amber-700 dark:text-amber-400" },
  { value: "jobs", label: "Postulaciones", activeClass: "bg-orange-500/15 text-orange-700 dark:text-orange-400" },
  { value: "archived", label: "Cerradas", activeClass: "bg-foreground/10 text-foreground" },
];

/** Filtros por etiqueta (v175), combinables entre sí y con la vista. */
type LabelFilters = {
  status: WhatsAppChatStatus | null;
  alert: AlertKey | null;
  category: WhatsAppCategory | null;
  source: WhatsAppSource | "direct" | null;
};

const NO_FILTERS: LabelFilters = { status: null, alert: null, category: null, source: null };

/** Links viejos (?filter=confirm, ?filter=followup…) de antes de v175: pasan al filtro equivalente. */
const LEGACY_FILTERS: Record<string, Partial<LabelFilters>> = {
  confirm: { status: "to_confirm" },
  confirmed: { status: "confirmed" },
  transfer: { alert: "transfer" },
  followup: { alert: "followUp" },
  alert: { alert: "urgent" },
};

function listHref(filter: FilterValue, labels: LabelFilters): string {
  const params = new URLSearchParams();
  if (filter !== "all") params.set("filter", filter);
  if (labels.status) params.set("status", labels.status);
  if (labels.alert) params.set("alert", labels.alert);
  if (labels.category) params.set("cat", labels.category);
  if (labels.source) params.set("src", labels.source);
  const query = params.toString();
  return query ? `/whatsapp?${query}` : "/whatsapp";
}

/** Chats que se muestran de entrada y que suma cada «Ver más» (v298). */
const PAGE_SIZE = 60;

function parseShown(raw: string | undefined): number {
  const n = Number(raw);
  return Number.isInteger(n) && n > PAGE_SIZE ? n : PAGE_SIZE;
}

function matches(c: InboxRow, f: LabelFilters, skip?: keyof LabelFilters): boolean {
  // Un chat interno (v231) no tiene estado comercial: no entra en ningún filtro de estado.
  if (skip !== "status" && f.status && (c.status !== f.status || isInternalChat(c))) return false;
  if (skip !== "alert" && f.alert && !hasAlert(c.alerts, f.alert)) return false;
  if (skip !== "category" && f.category && c.category !== f.category) return false;
  if (skip !== "source" && f.source && (c.source ?? "direct") !== f.source) return false;
  return true;
}

function FilterChips<T extends string>({
  title,
  options,
  active,
  hrefFor,
  count,
}: {
  title: string;
  options: { value: T; label: string }[];
  active: T | null;
  hrefFor: (value: T | null) => string;
  count: (value: T) => number;
}) {
  const chip = "shrink-0 whitespace-nowrap rounded-full border px-3 py-1 font-medium transition-colors";
  return (
    <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 text-xs sm:mx-0 sm:flex-wrap sm:px-0">
      <span className="w-14 shrink-0 text-foreground/50">{title}:</span>
      {options.map((o) => (
        <Link
          key={o.value}
          href={hrefFor(active === o.value ? null : o.value)}
          className={`${chip} ${
            active === o.value
              ? "border-foreground bg-foreground text-background"
              : "border-foreground/15 text-foreground/60 hover:bg-foreground/5"
          }`}
        >
          {o.label} ({count(o.value)})
        </Link>
      ))}
    </div>
  );
}

function FilterTabs({
  counts,
  active,
  labels,
  inView,
}: {
  counts: Record<FilterValue, number>;
  active: FilterValue;
  labels: LabelFilters;
  inView: InboxRow[];
}) {
  const chip = "shrink-0 whitespace-nowrap rounded-full px-3 py-1 font-medium transition-colors";
  const facet = <K extends keyof LabelFilters>(key: K) => ({
    active: labels[key],
    hrefFor: (value: LabelFilters[K] | null) => listHref(active, { ...labels, [key]: value }),
    count: (value: NonNullable<LabelFilters[K]>) =>
      inView.filter((c) => matches(c, { ...labels, [key]: value }, undefined)).length,
  });
  const anyFilter = Object.values(labels).some(Boolean);
  return (
    <div className="flex flex-col gap-2">
      <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 text-sm sm:mx-0 sm:flex-wrap sm:px-0">
        {FILTER_TABS.map((tab) => (
          <Link
            key={tab.value}
            href={listHref(tab.value, tab.value === "jobs" ? NO_FILTERS : labels)}
            title={tab.hint}
            className={`${chip} ${active === tab.value ? tab.activeClass : "text-foreground/60 hover:bg-foreground/5"}`}
          >
            {tab.label} ({counts[tab.value]})
          </Link>
        ))}
      </div>
      {active !== "jobs" ? (
        <>
          <FilterChips title="Estado" options={STATUSES} {...facet("status")} />
          <FilterChips title="Alerta" options={ALERTS} {...facet("alert")} />
          <FilterChips title="Tema" options={CATEGORIES.filter((c) => c.value !== "job")} {...facet("category")} />
          {/* Sin la fila de Fuente (v185, pedido del dueño): se sigue viendo y editando en cada chat. Un link viejo con ?src= sigue filtrando. */}
          {anyFilter ? (
            <Link href={listHref(active, NO_FILTERS)} className="self-start text-xs text-foreground/60 underline underline-offset-2">
              Quitar filtros
            </Link>
          ) : null}
        </>
      ) : null}
    </div>
  );
}

const EMPTY_STATE_LABEL: Record<FilterValue, string> = {
  all: "",
  open: "No hay conversaciones esperando una respuesta nuestra.",
  waiting: "No hay conversaciones esperando al cliente.",
  jobs: "No hay postulaciones laborales.",
  unread: "No hay conversaciones no leídas.",
  archived: "No hay conversaciones cerradas.",
};

export default async function WhatsAppPage({
  searchParams,
}: {
  searchParams: Promise<{ filter?: string; cat?: string; status?: string; alert?: string; src?: string; n?: string }>;
}) {
  const user = await requireUser();
  const { filter, cat, status, alert, src, n } = await searchParams;
  const active: FilterValue = FILTER_TABS.find((t) => t.value === filter)?.value ?? "all";
  const legacy = (filter && LEGACY_FILTERS[filter]) || {};
  const labels: LabelFilters =
    active === "jobs"
      ? NO_FILTERS
      : {
          status: parseStatus(status) ?? legacy.status ?? null,
          alert: parseAlert(alert) ?? legacy.alert ?? null,
          category: parseCategory(cat),
          source: src === "direct" ? "direct" : (SOURCES.find((s) => s.value === src)?.value ?? null),
        };
  const sort = parseChatSort((await cookies()).get(CHAT_SORT_COOKIE)?.value);

  // Bot de IA y entrenamiento: visible para cualquier empleado, no solo admin
  // — es entrenamiento en equipo, no una función administrativa.
  const botConfig = await prisma.whatsAppBotConfig.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} });
  const [allConversations, botDocuments, botEscalations, inactiveCount, templateContext] = await Promise.all([
    listInbox(botConfig, sort),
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
    // Variables `{{…}}` de Políticas y Ejemplos con los valores de hoy (v194).
    getTemplateContext(),
  ]);
  const archived = allConversations.filter((c) => c.archivedAt != null);
  // Los CV van en su propia bandeja, fuera de la comercial.
  const jobs = allConversations.filter((c) => c.archivedAt == null && c.category === "job");
  const inbox = allConversations.filter((c) => c.archivedAt == null && c.category !== "job");
  const inFilter = (value: FilterValue) => {
    if (value === "archived") return archived;
    if (value === "jobs") return jobs;
    if (value === "all") return inbox;
    if (value === "open") return inbox.filter((c) => c.owesReply);
    if (value === "waiting") return inbox.filter((c) => c.awaitsClient);
    return inbox.filter((c) => c.unread);
  };
  const counts = Object.fromEntries(FILTER_TABS.map((t) => [t.value, inFilter(t.value).length])) as Record<
    FilterValue,
    number
  >;
  const inView = inFilter(active);
  const matching = inView.filter((c) => matches(c, labels));
  const shown = parseShown(n);
  const visible = matching.slice(0, shown);
  // «Marcar todos como leídos» alcanza a toda la vista, no solo a lo que se ve.
  // Los que tienen una alerta no se tocan: se resuelven contestando o de a uno.
  const unreadInView = matching.filter((c) => c.unread && !c.alertAt && !c.alerts.urgent);
  const anyFilter = Object.values(labels).some(Boolean);
  const [conversations, jobAttachments] = await Promise.all([
    withListDetails(visible),
    active === "jobs" ? listJobAttachments(visible.map((c) => c.id)) : [],
  ]);
  const viewHref = listHref(active, labels);
  const filters = <FilterTabs counts={counts} active={active} labels={labels} inView={inView} />;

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
          policies={
            <PoliciesEditor
              policies={botConfig.policies as { topic: string; text: string }[]}
              context={templateContext}
              notice={<KmPackWebAlert />}
            />
          }
          security={
            <SecurityForm
              blockedWords={botConfig.blockedWords as string[]}
              escalationWords={botConfig.escalationWords as string[]}
              handoffMessage={botConfig.handoffMessage}
            />
          }
          states={
            <StatesPanel
              rules={{
                ruleQuoted: botConfig.ruleQuoted,
                ruleToConfirm: botConfig.ruleToConfirm,
                ruleConfirmed: botConfig.ruleConfirmed,
                urgentHours: botConfig.urgentHours,
                depositPercent: botConfig.depositPercent,
                followUpStaleDays: botConfig.followUpStaleDays,
              }}
            />
          }
          examples={
            <ExamplesEditor examples={botConfig.examples as { question: string; answer: string }[]} context={templateContext} />
          }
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
          {OWES_REPLY_HELP} Contestá, usá «Marcar como respondido» en el chat si no hace falta responder, o cerrala.
        </p>
      ) : active === "waiting" ? (
        <p className="flex items-center gap-1.5 text-sm text-foreground/60">
          El último mensaje es nuestro.
          <HelpTip>Del equipo o del bot. No suman en el Inicio: si el cliente contesta, pasan a Por responder.</HelpTip>
        </p>
      ) : null}
      {conversations.length === 0 ? (
        <>
          {filters}
          <p className="rounded-lg border border-foreground/10 px-4 py-3 text-sm text-foreground/50">
            {anyFilter
              ? "No hay conversaciones con estos filtros en esta vista."
              : active === "all"
              ? "Todavía no llegó ningún mensaje. Si ya conectaste la cuenta en Configuración → WhatsApp, esperá a que un cliente escriba, o revisá que el webhook esté dado de alta en Chakra."
              : EMPTY_STATE_LABEL[active]}
          </p>
        </>
      ) : (
        <ConversationList
          key={viewHref}
          archivedView={active === "archived"}
          openView={active === "open"}
          conversations={conversations}
          total={matching.length}
          moreHref={
            matching.length > shown ? `${viewHref}${viewHref.includes("?") ? "&" : "?"}n=${shown + PAGE_SIZE}` : undefined
          }
          unreadInView={{
            ids: unreadInView.map((c) => c.id),
            seenUntil: new Date(Math.max(0, ...unreadInView.map((c) => c.lastInboundAt?.getTime() ?? 0))).toISOString(),
          }}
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
