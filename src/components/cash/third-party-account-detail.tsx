import type { ReactNode } from "react";
import { ThirdPartyActionsHelp } from "./third-party-help";
import { ButtonLink } from "@/components/ui/button";
import { WhatsappAccountLink } from "./whatsapp-link";
import { BalanceLine } from "./balance-line";
import { AccountReference } from "./account-reference";
import { ThirdPartyLedgerMonths } from "./third-party-ledger-months";
import { CajaSectionNav } from "./caja-section-nav";
import { groupProviderLedgerByMonth } from "@/lib/provider-ledger-grouping";
import { formatDateInput } from "@/lib/datetime";
import type { ThirdPartyBalance, ThirdPartyLedgerRow } from "@/lib/third-party-accounts";

type PaymentMethodOption = { id: string; name: string; requiresNote?: boolean };

/**
 * Página individual de una cuenta ajena (proveedor o asociado) —
 * `/caja/proveedores/[id]` y `/caja/asociados/[id]`, mismo layout que
 * `/caja/saldos/[id]`: título + saldo alineados, botones de alta rápida
 * (`quickActions`, específicos de cada ownership), historial completo
 * agrupado por mes. `quickActions` es un slot para no duplicar esta página
 * entre proveedor/asociado, que solo difieren en qué formularios ofrecen.
 */
export function ThirdPartyAccountDetail({
  account,
  activeSection,
  ledger,
  isAdmin,
  paymentMethods,
  quickActions,
}: {
  account: ThirdPartyBalance;
  activeSection: "proveedores" | "asociados";
  ledger: ThirdPartyLedgerRow[];
  isAdmin: boolean;
  paymentMethods: PaymentMethodOption[];
  quickActions: ReactNode;
}) {
  const groups = groupProviderLedgerByMonth(ledger, new Date());
  const currentMonthKey = formatDateInput(new Date()).slice(0, 7);

  return (
    <div className="flex flex-col gap-6">
      <CajaSectionNav active={activeSection} showSaldos={isAdmin} showAsociados={isAdmin} />

      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold tracking-tight">
            {account.name}{" "}
            <ThirdPartyActionsHelp ownership={activeSection === "asociados" ? "associate" : "provider"} />
          </h1>
          {account.subaccounts.length > 0 && (
            <p className="text-sm text-foreground/60">Incluye {account.subaccounts.map((s) => s.name).join(", ")}</p>
          )}
          {account.whatsappConversationId && (
            <div className="mt-1">
              <WhatsappAccountLink conversationId={account.whatsappConversationId} />
            </div>
          )}
        </div>
        <div className="shrink-0 text-right">
          <BalanceLine balance={account.balance} />
        </div>
      </div>

      <AccountReferences account={account} />

      {quickActions}

      <ThirdPartyLedgerMonths
        groups={groups}
        currentMonthKey={currentMonthKey}
        principalName={account.name}
        isAdmin={isAdmin}
        paymentMethods={paymentMethods}
        accountOptions={[
          { id: account.id, name: account.name, requiresNote: account.requiresNote },
          ...account.subaccounts.map((s) => ({ ...s, parentId: account.id })),
        ]}
      />

      <ButtonLink href="/caja" variant="secondary">
        Volver a Caja
      </ButtonLink>
    </div>
  );
}

/**
 * Datos para pagarle (alias, CBU…) sin ir a Configuración → Medios de pago:
 * los de la cuenta principal a la vista y, si hay subcuentas con datos
 * cargados, los de cada una en un desplegable.
 */
function AccountReferences({ account }: { account: ThirdPartyBalance }) {
  const others = account.subaccounts.filter((s) => s.active && s.reference);
  if (!account.reference && others.length === 0) return null;
  return (
    <div className="flex flex-col gap-2">
      {account.reference && (
        <AccountReference reference={account.reference} title={`Datos para pagar — ${account.name}`} />
      )}
      {others.length > 0 && (
        <details className="group" open={!account.reference}>
          <summary className="cursor-pointer text-xs font-medium text-foreground/60">
            Datos de las otras cuentas ({others.length})
          </summary>
          <div className="mt-2 flex flex-col gap-2">
            {others.map((s) => (
              <AccountReference key={s.id} reference={s.reference!} title={s.name} />
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
