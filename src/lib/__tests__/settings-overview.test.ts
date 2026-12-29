import { describe, it, expect } from "vitest";
import { buildCloudStatus, buildSettingsOverview, type SettingsFacts } from "@/lib/settings-overview";

const GB = 1024 ** 3;

function facts(over: Partial<SettingsFacts> = {}): SettingsFacts {
  return {
    checklistItems: 12,
    paymentMethods: 8,
    ownAccountsWithoutReference: [],
    expenseCategories: 5,
    contractVersions: 3,
    roomContractVersions: 0,
    ownerContractVersions: 1,
    email: { hasResendKey: true, hasAdminEmail: true, hasFrom: true },
    whatsapp: { connected: true, hasWebhookSecret: true },
    bot: { enabled: true, model: "claude-sonnet-5-5", depositPercent: 30 },
    hasLlm: true,
    activeUsers: 6,
    activeApiTokens: 0,
    aiCostThisMonth: 4.2,
    ...over,
  };
}

describe("buildSettingsOverview", () => {
  it("todo configurado: sin avisos y con el estado de cada pantalla", () => {
    const { status, pendings } = buildSettingsOverview(facts());
    expect(pendings).toEqual([]);
    expect(status["settings-payment-methods"]).toEqual({ text: "8 activos", tone: "muted" });
    expect(status["settings-contract"].text).toBe("Versión 3");
    expect(status["settings-room-contract"].text).toBe("Texto original");
    expect(status["settings-whatsapp-bot"]).toEqual({ text: "Encendido · Sonnet 5.5", tone: "ok" });
    expect(status["settings-whatsapp"]).toEqual({ text: "Conectada", tone: "ok" });
    expect(status["settings-emails"]).toEqual({ text: "Listos", tone: "ok" });
    expect(status["settings-ai-usage"].text).toContain("este mes");
    // 0 tokens: no se muestra nada
    expect(status["settings-api-tokens"]).toBeUndefined();
  });

  it("cuentas sin CBU/alias y bot sin % de seña generan avisos con su link", () => {
    const { status, pendings } = buildSettingsOverview(
      facts({ ownAccountsWithoutReference: ["Galicia", "Stripe"], bot: { enabled: false, model: "claude-haiku-4-5-20251001", depositPercent: null } }),
    );
    expect(status["settings-payment-methods"]).toEqual({ text: "2 sin CBU/alias", tone: "warn" });
    expect(status["settings-whatsapp-bot"]).toEqual({ text: "Apagado", tone: "muted" });
    expect(pendings.map((p) => p.href)).toEqual(["/settings/payment-methods", "/settings/whatsapp/bot?tab=Etiquetas"]);
    expect(pendings[0].text).toMatch(/^2 cuentas sin CBU\/CVU ni alias: Galicia y Stripe\./);
    expect(pendings[0].text).toContain("«No usa CBU/CVU ni alias»");
  });

  it("correos y WhatsApp sin configurar", () => {
    const { status, pendings } = buildSettingsOverview(
      facts({ email: { hasResendKey: false, hasAdminEmail: true, hasFrom: false }, whatsapp: { connected: false, hasWebhookSecret: false } }),
    );
    expect(status["settings-emails"]).toEqual({ text: "Faltan 2 datos", tone: "warn" });
    expect(buildSettingsOverview(facts({ email: { hasResendKey: true, hasAdminEmail: true, hasFrom: false } })).status["settings-emails"].text).toBe("Falta remitente");
    expect(status["settings-whatsapp"]).toEqual({ text: "Sin conectar", tone: "warn" });
    expect(pendings).toHaveLength(3);
  });

  it("sin clave de IA, el bot lo avisa aunque esté encendido", () => {
    const { status, pendings } = buildSettingsOverview(facts({ hasLlm: false }));
    expect(status["settings-whatsapp-bot"].tone).toBe("warn");
    expect(pendings[0].text).toContain("clave de la IA");
  });

  it("un dato que no se pudo consultar deja la fila sin estado y sin aviso", () => {
    const { status, pendings } = buildSettingsOverview(
      facts({ paymentMethods: null, ownAccountsWithoutReference: null, whatsapp: null, bot: null, email: null }),
    );
    expect(status["settings-payment-methods"]).toBeUndefined();
    expect(status["settings-whatsapp"]).toBeUndefined();
    expect(status["settings-whatsapp-bot"]).toBeUndefined();
    expect(pendings).toEqual([]);
  });

  it("nube: casi llena en ámbar; sin R2 muestra la base", () => {
    const cloud = { fileBytes: 3 * GB, fileLimitBytes: 10 * GB, databaseBytes: null };
    expect(buildCloudStatus(cloud)?.tone).toBe("muted");
    expect(buildCloudStatus({ ...cloud, fileBytes: 9.5 * GB })?.tone).toBe("warn");
    expect(buildCloudStatus({ ...cloud, fileBytes: null, databaseBytes: 50 * 1024 ** 2 })?.text).toMatch(/^Base: /);
    expect(buildCloudStatus({ ...cloud, fileBytes: null })).toBeNull();
  });
});

describe("aviso de cuentas sin CBU/alias (v239)", () => {
  it("una sola cuenta, en singular", () => {
    const { pendings } = buildSettingsOverview(facts({ ownAccountsWithoutReference: ["Wise"] }));
    expect(pendings[0].text).toMatch(/^Sin CBU\/CVU ni alias: Wise\./);
  });

  it("muchas cuentas: muestra 4 y cuántas más", () => {
    const { pendings } = buildSettingsOverview(facts({ ownAccountsWithoutReference: ["A", "B", "C", "D", "E", "F"] }));
    expect(pendings[0].text).toContain("A, B, C, D y 2 más");
  });
});
