import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import { headers } from "next/headers";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { SectionHeading } from "@/components/ui/section-heading";
import { Badge } from "@/components/ui/badge";
import { formatDateTime } from "@/lib/datetime";
import { READ_TOOLS, WRITE_TOOLS } from "@/lib/api/read-tools";
import { API_SCOPES } from "@/lib/api/token-format";
import { ApiTokenCreator } from "./api-token-creator";
import { RevokeApiTokenButton } from "./revoke-api-token-button";
import { SettingsBackLink } from "@/components/settings/settings-back-link";

export const metadata: Metadata = { title: "Acceso para agentes — Andes" };

async function appBaseUrl(): Promise<string> {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.replace(/\/$/, "");
  if (configured) return configured;
  const h = await headers();
  const host = h.get("x-forwarded-host") ?? h.get("host") ?? "localhost:3000";
  const proto = h.get("x-forwarded-proto") ?? (host.startsWith("localhost") ? "http" : "https");
  return `${proto}://${host}`;
}

/**
 * Configuración → Acceso para agentes (v165): tokens de solo lectura para que
 * rutinas y agentes consulten Andes por MCP (`/api/mcp`) o REST (`/api/v1`)
 * sin depender del login en el navegador. La lista de qué pueden consultar
 * sale de `READ_TOOLS` (v166 sumó flota, Habitaciones, tareas y Reportes).
 */
export default async function ApiTokensSettingsPage() {
  await requireAdmin();
  const [tokens, baseUrl] = await Promise.all([
    prisma.apiToken.findMany({ orderBy: [{ revokedAt: { sort: "desc", nulls: "first" } }, { createdAt: "desc" }] }),
    appBaseUrl(),
  ]);

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <SettingsBackLink />
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Acceso para agentes</h1>
            <HelpTip>
              Tokens para que una rutina o un agente (Claude, Grok, scripts) consulte reservas, Caja, flota, Habitaciones,
              tareas y Reportes sin iniciar sesión, y si lo permitís, cargue ingresos y egresos. Cada token actúa con los
              permisos de quien lo creó y deja de andar si lo revocás o si ese usuario pierde el acceso de administrador.
            </HelpTip>
          </div>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <SectionHeading>Nuevo token</SectionHeading>
        <ApiTokenCreator baseUrl={baseUrl} />
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeading>Tokens ({tokens.length})</SectionHeading>
        {tokens.length === 0 ? (
          <p className="rounded-lg border border-foreground/10 px-3 py-2 text-sm text-foreground/50">
            Todavía no hay tokens.
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
            {tokens.map((t) => (
              <li key={t.id} className={`flex flex-col gap-1 px-4 py-3 text-sm ${t.revokedAt ? "opacity-60" : ""}`}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-medium">{t.name}</span>
                  <span className="flex shrink-0 gap-1">
                    {t.scopes.includes(API_SCOPES.cashWrite) && <Badge tone="amber">Carga Caja</Badge>}
                    {t.scopes.includes(API_SCOPES.pricingWrite) && <Badge tone="amber">Precios USD</Badge>}
                    {!t.scopes.includes(API_SCOPES.cashWrite) && !t.scopes.includes(API_SCOPES.pricingWrite) && <Badge>Solo lectura</Badge>}
                    {t.revokedAt ? <Badge tone="red">Revocado</Badge> : <Badge tone="emerald">Activo</Badge>}
                  </span>
                </div>
                <p className="text-xs text-foreground/50">
                  <span className="font-mono">{t.tokenPrefix}…</span> · de {t.userName} · creado {formatDateTime(t.createdAt)}
                </p>
                <p className="text-xs text-foreground/50">
                  {t.revokedAt
                    ? `Revocado por ${t.revokedByName ?? "—"} · ${formatDateTime(t.revokedAt)}`
                    : t.lastUsedAt
                      ? `Último uso: ${formatDateTime(t.lastUsedAt)}`
                      : "Sin usar todavía"}
                </p>
                {!t.revokedAt && <RevokeApiTokenButton id={t.id} name={t.name} />}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="flex flex-col gap-2 text-sm">
        <SectionHeading>Qué puede consultar</SectionHeading>
        <ul className="flex flex-col gap-2">
          {READ_TOOLS.map((t) => (
            <li key={t.name} className="rounded-lg border border-foreground/10 px-3 py-2">
              <p className="font-medium">
                {t.title} <span className="font-mono text-xs text-foreground/50">{t.name}</span>
              </p>
              <p className="text-xs text-foreground/60">{t.description}</p>
            </li>
          ))}
        </ul>
        <p className="text-xs text-foreground/50">
          Nada de esto escribe ni modifica datos. Las cuentas «Solo Finanzas» solo aparecen si quien creó el token las ve.
        </p>
      </section>

      <section className="flex flex-col gap-2 text-sm">
        <SectionHeading>Qué puede cargar y borrar (con «Carga Caja»)</SectionHeading>
        <ul className="flex flex-col gap-2">
          {WRITE_TOOLS.map((t) => (
            <li key={t.name} className="rounded-lg border border-amber-500/30 px-3 py-2">
              <p className="font-medium">
                {t.title} <span className="font-mono text-xs text-foreground/50">{t.name}</span>
              </p>
              <p className="text-xs text-foreground/60">{t.description}</p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
