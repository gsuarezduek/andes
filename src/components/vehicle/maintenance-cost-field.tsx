"use client";

import { useState } from "react";
import { SelectField, TextField } from "@/components/ui/fields";
import { ToggleButton } from "@/components/ui/toggle-button";
import { groupSubaccounts } from "@/lib/subaccount-order";
import type { CostAccountOption, MaintenanceCostOptions } from "@/lib/maintenance-cost";

type CostMode = "debt" | "paid";

const amberNote =
  "rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-sm text-amber-700 dark:text-amber-400";

/** `<option>`s de un grupo de cuentas, con las subcuentas debajo de su principal ("↳"). */
function AccountGroup({ label, accounts }: { label: string; accounts: CostAccountOption[] }) {
  if (accounts.length === 0) return null;
  return (
    <optgroup label={label}>
      {groupSubaccounts(accounts).map(({ item, isChild }) => (
        <option key={item.id} value={item.id}>
          {isChild ? `↳ ${item.name}` : item.name}
        </option>
      ))}
    </optgroup>
  );
}

/**
 * Qué pasa con el costo de un mantenimiento (ver `prepareMaintenanceCost`):
 *
 * - **Queda a deber** (default): deuda en la cuenta corriente del
 *   proveedor/asociado; el pago se anota después desde Caja. La casilla "No
 *   cargar deuda" (`skipDebt`) deja el costo solo anotado, para cuando se
 *   registra con una compensación entre cuentas corrientes.
 * - **Ya se pagó** (v189): egreso de Caja desde una cuenta propia (Origen) a
 *   una cuenta ajena (Destino opcional, incluidas las de gastos varios como
 *   «Otros»), con categoría opcional.
 *
 * `<select>` nativos (no `PaymentMethodPicker`) para que `required` lo valide
 * el navegador antes de enviar.
 */
export function MaintenanceCostField({ options }: { options: MaintenanceCostOptions }) {
  const { accounts, categories } = options;
  const [mode, setMode] = useState<CostMode>("debt");
  const [accountId, setAccountId] = useState("");
  const [skipDebt, setSkipDebt] = useState(false);
  const [originId, setOriginId] = useState("");
  const [recipientId, setRecipientId] = useState("");

  const providers = accounts.filter((a) => a.ownership === "provider");
  const associates = accounts.filter((a) => a.ownership === "associate");
  const own = accounts.filter((a) => a.ownership === "own");
  const misc = accounts.filter((a) => a.ownership === "misc");
  const debtAccount = accounts.find((a) => a.id === accountId);
  const origin = accounts.find((a) => a.id === originId);
  const recipient = accounts.find((a) => a.id === recipientId);
  const recipientHasCurrentAccount = recipient?.ownership === "provider" || recipient?.ownership === "associate";

  return (
    <>
      <input type="hidden" name="costMode" value={mode} />
      <div className="flex flex-col gap-1.5">
        <span className="text-sm font-medium text-foreground/80">¿Cómo se pagó?</span>
        <div className="grid grid-cols-2 gap-2">
          <ToggleButton active={mode === "debt"} onClick={() => setMode("debt")}>
            Queda a deber
          </ToggleButton>
          <ToggleButton active={mode === "paid"} onClick={() => setMode("paid")}>
            Ya se pagó
          </ToggleButton>
        </div>
      </div>

      {mode === "paid" ? (
        <>
          {own.length === 0 ? (
            <p className={amberNote}>No hay cuentas propias activas para elegir de dónde salió la plata.</p>
          ) : (
            <SelectField
              id="costOriginId"
              label="Origen"
              hint={origin ? undefined : "De qué cuenta salió la plata (ej. Efectivo)."}
              required
              value={originId}
              onChange={(e) => setOriginId(e.target.value)}
            >
              <option value="" disabled>
                Elegí de dónde salió la plata
              </option>
              {groupSubaccounts(own).map(({ item, isChild }) => (
                <option key={item.id} value={item.id}>
                  {isChild ? `↳ ${item.name}` : item.name}
                </option>
              ))}
            </SelectField>
          )}
          {origin?.requiresNote && (
            <TextField id="costOriginNote" label="¿A dónde fue? (origen)" hint="Obligatorio para esta cuenta" required />
          )}
          <SelectField
            id="costRecipientId"
            label="Destino"
            hint={recipient ? undefined : "Opcional — a quién se le pagó."}
            value={recipientId}
            onChange={(e) => setRecipientId(e.target.value)}
          >
            <option value="">Sin destino específico</option>
            <AccountGroup label="Proveedores" accounts={providers} />
            <AccountGroup label="Asociados" accounts={associates} />
            <AccountGroup label="Varios" accounts={misc} />
          </SelectField>
          {recipient?.requiresNote && (
            <TextField id="costRecipientNote" label="¿A dónde fue? (destino)" hint="Obligatorio para este destino" required />
          )}
          {categories.length > 0 && (
            <SelectField id="costCategoryId" label="Categoría" hint="Opcional" defaultValue="">
              <option value="">Sin categoría</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </SelectField>
          )}
          {origin && (
            <p className={amberNote}>
              Sale como <strong>egreso</strong> de <strong>{origin.name}</strong> en Caja
              {recipient ? (
                <>
                  , pagado a <strong>{recipient.name}</strong>
                </>
              ) : null}
              .
              {recipientHasCurrentAccount &&
                " En su cuenta corriente se anotan la deuda y el pago juntos, así que queda saldado."}
            </p>
          )}
        </>
      ) : (
        <>
          {!skipDebt &&
            (providers.length + associates.length === 0 ? (
              <p className={amberNote}>
                No hay proveedores cargados. Creá uno en Configuración → Medios de pago (pestaña Proveedores) para
                poder cargarle la deuda, o elegí «Ya se pagó».
              </p>
            ) : (
              <>
                <SelectField
                  id="accountId"
                  label="Proveedor"
                  hint={debtAccount ? undefined : "A quién se le debe este gasto."}
                  required
                  value={accountId}
                  onChange={(e) => setAccountId(e.target.value)}
                >
                  <option value="" disabled>
                    Elegí a quién se le debe
                  </option>
                  <AccountGroup label="Proveedores" accounts={providers} />
                  <AccountGroup label="Asociados" accounts={associates} />
                </SelectField>
                {debtAccount && (
                  <p className={amberNote}>
                    Se anota como <strong>deuda</strong> en la cuenta corriente de{" "}
                    <strong>{debtAccount.name}</strong>. No aparece como egreso en la caja: el pago se registra
                    después, cuando se le pague, desde Caja →{" "}
                    {debtAccount.ownership === "associate" ? "Asociados" : "Cuentas corrientes"}.
                  </p>
                )}
                {debtAccount?.requiresNote && (
                  <TextField id="accountNote" label="¿A dónde fue?" hint="Obligatorio para esta cuenta" required />
                )}
              </>
            ))}
          <label className="flex items-start gap-2 text-sm text-foreground/70">
            <input
              type="checkbox"
              name="skipDebt"
              checked={skipDebt}
              onChange={(e) => setSkipDebt(e.target.checked)}
              className="mt-0.5 h-4 w-4 rounded border-foreground/30"
            />
            <span>
              No cargar deuda
              <span className="block text-xs text-foreground/50">
                Solo deja anotado el costo. Usalo cuando lo vas a registrar con una compensación entre cuentas
                corrientes (Caja → Compensar), que ya carga la deuda.
              </span>
            </span>
          </label>
          {skipDebt && (
            <p className="rounded-lg border border-foreground/10 bg-foreground/5 p-3 text-sm text-foreground/70">
              El costo queda anotado en el mantenimiento, pero <strong>no se carga ninguna deuda</strong> ni
              movimiento de caja. Acordate de registrar la compensación desde Caja.
            </p>
          )}
        </>
      )}
    </>
  );
}
