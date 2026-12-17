import type { Metadata } from "next";
import Link from "next/link";
import { requireAdmin } from "@/lib/auth-helpers";
import { countInactiveConversations } from "@/lib/whatsapp/conversations";
import { prisma } from "@/lib/prisma";
import { MAX_DOCUMENTS } from "@/lib/whatsapp/bot/documents";
import { BotSettingsTabs } from "@/components/whatsapp-bot/bot-settings-tabs";
import { PersonalityForm } from "@/components/whatsapp-bot/personality-form";
import { PoliciesEditor } from "@/components/whatsapp-bot/policies-editor";
import { SecurityForm } from "@/components/whatsapp-bot/security-form";
import { StatesPanel } from "@/components/whatsapp-bot/states-panel";
import { ExamplesEditor } from "@/components/whatsapp-bot/examples-editor";
import { DocumentsPanel } from "@/components/whatsapp-bot/documents-panel";
import { QualityPanel } from "@/components/whatsapp-bot/quality-panel";
import { Playground } from "@/components/whatsapp-bot/playground";
import { InboxSettingsPanel } from "@/components/whatsapp-bot/inbox-settings-panel";
import { inboxSettings } from "@/lib/whatsapp/inbox-settings";
import { getTemplateContext } from "@/lib/whatsapp/template-values";
import { KmPackWebAlert } from "@/components/settings/km-pack-web-alert";
import { SettingsBackLink } from "@/components/settings/settings-back-link";

export const metadata: Metadata = { title: "Bot de WhatsApp — Andes" };

export default async function WhatsAppBotSettingsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await requireAdmin();
  const { tab } = await searchParams;

  const [config, documents, escalations, inactiveCount, templateContext] = await Promise.all([
    prisma.whatsAppBotConfig.upsert({ where: { id: 1 }, create: { id: 1 }, update: {} }),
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
    // Las mismas variables que las plantillas rápidas, con los valores de hoy (v194).
    getTemplateContext(),
  ]);

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-6">
      <div>
        <SettingsBackLink />
        <h1 className="text-2xl font-bold tracking-tight">Bot de WhatsApp</h1>
        <p className="text-sm text-foreground/60">
          Responde automáticamente los mensajes entrantes con Claude (IA).{" "}
          <Link href="/settings/ai-usage" className="underline underline-offset-2">
            Ver consumo y costo
          </Link>
        </p>
      </div>

      <BotSettingsTabs
        initialTab={tab}
        personality={
          <PersonalityForm
            enabled={config.enabled}
            onlyNewConversations={config.onlyNewConversations}
            trainingPhones={config.trainingPhones as string[]}
            prompt={config.prompt}
            model={config.model}
            scheduleEnabled={config.scheduleEnabled}
            scheduleFromHour={config.scheduleFromHour}
            scheduleToHour={config.scheduleToHour}
            bookingLinkMinutes={config.bookingLinkMinutes}
          />
        }
        policies={
          <PoliciesEditor
            policies={config.policies as { topic: string; text: string }[]}
            context={templateContext}
            notice={<KmPackWebAlert />}
          />
        }
        security={
          <SecurityForm
            blockedWords={config.blockedWords as string[]}
            escalationWords={config.escalationWords as string[]}
            handoffMessage={config.handoffMessage}
          />
        }
        states={<StatesPanel
            rules={{
              ruleQuoted: config.ruleQuoted,
              ruleToConfirm: config.ruleToConfirm,
              ruleConfirmed: config.ruleConfirmed,
              urgentHours: config.urgentHours,
              depositPercent: config.depositPercent,
              followUpStaleDays: config.followUpStaleDays,
            }}
          />}
        examples={
          <ExamplesEditor examples={config.examples as { question: string; answer: string }[]} context={templateContext} />
        }
        inbox={<InboxSettingsPanel config={inboxSettings(config)} inactiveCount={inactiveCount} canAutoClose />}
        documents={<DocumentsPanel documents={documents} maxDocuments={MAX_DOCUMENTS} />}
        quality={<QualityPanel escalations={escalations} />}
        playground={<Playground />}
      />
    </div>
  );
}
