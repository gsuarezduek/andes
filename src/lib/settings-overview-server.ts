import "server-only";
import { unstable_cache } from "next/cache";
import { prisma } from "@/lib/prisma";
import { hasLlmKey } from "@/lib/llm-key";
import { R2_FREE_TIER_BYTES, getFileUsage } from "@/lib/cloud-usage";
import { usingR2 } from "@/lib/storage";
import { monthRangeUtc } from "@/lib/cash-period";
import { currentMonth } from "@/lib/llm-usage/months";
import { DEFAULT_BOT_MODEL } from "@/lib/whatsapp/bot/models";
import {
  buildCloudStatus,
  buildSettingsOverview,
  type SettingsFacts,
  type SettingsOverview,
  type SettingsStatus,
} from "@/lib/settings-overview";

/** Un dato que no se pudo consultar no rompe la página: esa fila queda sin estado. */
async function safe<T>(label: string, fn: () => Promise<T>): Promise<T | null> {
  try {
    return await fn();
  } catch (err) {
    console.error("settings overview:", label, err);
    return null;
  }
}

/** Recorrer el bucket de R2 lleva varias llamadas: en la lista de Configuración alcanza con el dato de la última hora. */
const cachedFileBytes = unstable_cache(
  async (): Promise<number | null> => {
    const usage = await getFileUsage();
    return usage.available ? usage.totalBytes : null;
  },
  ["settings-overview-file-bytes"],
  { revalidate: 3600 },
);

const hasEnv = (name: string) => Boolean(process.env[name]?.trim());

/**
 * Estado de la fila «Nube». Aparte del resto (v303): recorrer R2 tarda varios
 * segundos y el dato guardado se pierde en cada deploy, así que la página lo
 * muestra cuando llega, sin esperarlo.
 */
export async function getCloudStatus(): Promise<SettingsStatus | null> {
  const r2 = usingR2();
  const [fileBytes, databaseBytes] = await Promise.all([
    r2 ? safe("r2", () => cachedFileBytes()) : null,
    r2
      ? null
      : safe("database", async () => {
          const rows = await prisma.$queryRaw<{ bytes: bigint }[]>`SELECT pg_database_size(current_database()) AS bytes`;
          return Number(rows[0]?.bytes ?? 0);
        }),
  ]);
  return buildCloudStatus({ fileBytes, fileLimitBytes: R2_FREE_TIER_BYTES, databaseBytes });
}

/** Estados y avisos de la página de Configuración (v235), salvo la nube (`getCloudStatus`). */
export async function getSettingsOverview(): Promise<SettingsOverview> {
  const { start, end } = monthRangeUtc(currentMonth());

  const [
    checklistItems,
    paymentMethods,
    ownAccountsWithoutReference,
    expenseCategories,
    contractVersions,
    roomContractVersions,
    ownerContractVersions,
    emailSettings,
    whatsapp,
    bot,
    activeUsers,
    activeApiTokens,
    aiCost,
    hasLlm,
  ] = await Promise.all([
    safe("checklist", () => prisma.checklistItem.count({ where: { active: true } })),
    safe("payment methods", () => prisma.paymentMethod.count({ where: { active: true, parentId: null } })),
    // Mismas cuentas que `ownAccounts` (lectura de comprobantes).
    safe("own accounts", async () => {
      const rows = await prisma.paymentMethod.findMany({
        where: {
          ownership: "own",
          active: true,
          isCash: false,
          isBitcoin: false,
          noBankReference: false,
          OR: [{ reference: null }, { reference: "" }],
        },
        select: { name: true },
        orderBy: { ordering: "asc" },
      });
      return rows.map((r) => r.name);
    }),
    safe("expense categories", () => prisma.cashMovementCategory.count({ where: { active: true } })),
    safe("contract", () => prisma.contractVersion.count()),
    safe("room contract", () => prisma.roomContractVersion.count()),
    safe("owner contract", () => prisma.ownerContractVersion.count()),
    // Envueltos en `{ row }`: null = no se pudo consultar; `row: null` = todavía no hay fila.
    safe("email", async () => ({ row: await prisma.emailSettings.findUnique({ where: { id: 1 }, select: { fromAddress: true } }) })),
    safe("whatsapp", async () => ({
      row: await prisma.whatsAppSettings.findUnique({ where: { id: 1 }, select: { accessTokenEnc: true, webhookSecretEnc: true } }),
    })),
    safe("bot", async () => ({
      row: await prisma.whatsAppBotConfig.findUnique({ where: { id: 1 }, select: { enabled: true, model: true, depositPercent: true } }),
    })),
    safe("users", () => prisma.user.count({ where: { active: true } })),
    safe("api tokens", () => prisma.apiToken.count({ where: { revokedAt: null } })),
    safe("ai usage", () => prisma.llmUsage.aggregate({ where: { createdAt: { gte: start, lt: end } }, _sum: { costUsd: true } })),
    hasLlmKey(),
  ]);

  const facts: SettingsFacts = {
    checklistItems,
    paymentMethods,
    ownAccountsWithoutReference,
    expenseCategories,
    contractVersions,
    roomContractVersions,
    ownerContractVersions,
    email: emailSettings && {
      hasResendKey: hasEnv("RESEND_API_KEY"),
      hasAdminEmail: hasEnv("ADMIN_EMAIL"),
      hasFrom: Boolean(emailSettings.row?.fromAddress?.trim()) || hasEnv("EMAIL_FROM"),
    },
    whatsapp: whatsapp && {
      connected: Boolean(whatsapp.row?.accessTokenEnc),
      hasWebhookSecret: Boolean(whatsapp.row?.webhookSecretEnc),
    },
    // Sin fila todavía = valores por defecto del modelo (apagado, Haiku 4.5, sin % de seña).
    bot: bot && {
      enabled: bot.row?.enabled ?? false,
      model: bot.row?.model ?? DEFAULT_BOT_MODEL,
      depositPercent: bot.row?.depositPercent ?? null,
    },
    hasLlm,
    activeUsers,
    activeApiTokens,
    aiCostThisMonth: aiCost ? (aiCost._sum.costUsd ?? 0) : null,
  };
  return buildSettingsOverview(facts);
}
