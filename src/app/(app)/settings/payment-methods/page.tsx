import type { Metadata } from "next";
import { HelpTip } from "@/components/ui/help-tip";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { hasFinanceAccess } from "@/lib/user-permissions";
import { SubmitButton } from "@/components/ui/submit-button";
import { TextField, TextareaField, SelectField } from "@/components/ui/fields";
import { SectionHeading } from "@/components/ui/section-heading";
import { createPaymentMethod } from "./actions";
import { PaymentMethodsEditor } from "./payment-methods-editor";
import { WpPaymentMethodsEditor } from "@/components/settings/wp-payment-methods-editor";
import { SettingsBackLink } from "@/components/settings/settings-back-link";

export const metadata: Metadata = { title: "Medios de pago — Andes" };

export default async function PaymentMethodsSettingsPage() {
  const user = await requireAdmin();
  const canSeeFinanceOnly = hasFinanceAccess(user.role, user.owner);

  const rawAllItems = await prisma.paymentMethod.findMany({ orderBy: { ordering: "asc" } });
  // Una cuenta `financeOnly` no existe para quien no sea Finanzas/Socio
  // o el propietario — en esta pantalla, en Saldos, ni en ningún selector de
  // medio de pago de la app (ver `hasFinanceAccess`).
  const rawItems = canSeeFinanceOnly ? rawAllItems : rawAllItems.filter((it) => !it.financeOnly);
  // Los campos `Decimal` de Prisma no son serializables a un Client
  // Component (`PaymentMethodsEditor`) — se convierten a `number` acá mismo,
  // antes de cruzar ese límite (mismo criterio que el resto de la app, ver
  // `Number(...)` en src/lib/cash.ts).
  const items = rawItems.map((it) => ({
    ...it,
    adjustmentPercent: it.adjustmentPercent ? Number(it.adjustmentPercent) : null,
    optionalDiscountPercent: it.optionalDiscountPercent ? Number(it.optionalDiscountPercent) : null,
    commissionPercent: it.commissionPercent ? Number(it.commissionPercent) : null,
    commissionFixed: it.commissionFixed ? Number(it.commissionFixed) : null,
    expenseCommissionPercent: it.expenseCommissionPercent ? Number(it.expenseCommissionPercent) : null,
    expenseCommissionFixed: it.expenseCommissionFixed ? Number(it.expenseCommissionFixed) : null,
    balanceAdjustmentArs: Number(it.balanceAdjustmentArs),
    balanceAdjustmentUsd: Number(it.balanceAdjustmentUsd),
    balanceAdjustmentBtc: Number(it.balanceAdjustmentBtc),
  }));
  const categories = await prisma.cashMovementCategory.findMany({
    where: { active: true },
    orderBy: { ordering: "asc" },
    select: { id: true, name: true },
  });
  const wpItems = await prisma.wpPaymentMethod.findMany({
    orderBy: { name: "asc" },
    include: { paymentMethods: { select: { id: true } } },
  });
  // `active` null = sin dato de VikRentCar (plugin andes-sync < v1.8.0): se muestra.
  const activeWp = wpItems.filter((wp) => wp.active !== false);
  const inactiveWp = wpItems.filter((wp) => wp.active === false);
  const toWpRow = (wp: (typeof wpItems)[number]) => ({
    id: wp.id,
    name: wp.name,
    linkedIds: wp.paymentMethods.map((m) => m.id),
  });

  return (
    <div className="mx-auto flex max-w-lg flex-col gap-8">
      <div className="flex items-start justify-between gap-3">
        <div>
          <SettingsBackLink />
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Medios de pago</h1>
            <HelpTip>
              Se ofrecen al agregar un pago en la entrega. El % es un recargo que se aplica siempre
              sobre el importe de esa línea. Un descuento (ej. -10) en una cuenta propia o de un
              asociado queda como opcional: se marca en cada pago con una casilla. La referencia (alias/CVU) es solo interna: se le
              muestra al empleado al elegir el medio, nunca sale en el acta.
            </HelpTip>
          </div>
        </div>
      </div>

      <section className="flex flex-col gap-3">
        <SectionHeading>Nuevo medio de pago</SectionHeading>
        <form action={createPaymentMethod} className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-3">
          <div className="grid grid-cols-2 gap-3">
            <TextField id="name" label="Nombre" required placeholder="Ej. Tarjeta de crédito" />
            <TextField
              id="adjustmentPercent"
              label="% (recargo/descuento)"
              type="text"
              inputMode="decimal"
              placeholder="Ej. 10 o -5"
            />
          </div>
          <TextareaField id="reference" label="Referencia (alias/CVU)" rows={2} placeholder="Ej. Alias: mdzrentacar.mp" />
          <SelectField
            id="ownership"
            label="Tipo de cuenta"
            required
            defaultValue="own"
            hint="Asociado/Proveedor habilitan cuenta corriente (deuda) en Caja. Varios es un destino de egresos sueltos, sin cuenta corriente."
          >
            <option value="own">Propia</option>
            <option value="associate">Asociado</option>
            <option value="provider">Proveedor</option>
            <option value="misc">Varios</option>
          </SelectField>
          <label className="flex items-center gap-2 text-sm text-foreground/80">
            <input type="checkbox" name="requiresNote" className="h-4 w-4" />
            Requiere aclaración (ej. &quot;Otro&quot;: pide indicar a dónde fue el pago)
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground/80">
            <input type="checkbox" name="isCash" className="h-4 w-4" />
            Es efectivo físico (cuenta para el saldo de Billetera, en Caja)
          </label>
          <label className="flex items-center gap-2 text-sm text-foreground/80">
            <input type="checkbox" name="isBitcoin" className="h-4 w-4" />
            Es una cuenta Bitcoin (solo cuentas propias: saldo en BTC, aparte del disponible)
          </label>
          <div className="flex justify-end">
            <SubmitButton pendingLabel="Agregando…">Agregar</SubmitButton>
          </div>
        </form>
      </section>

      <section className="flex flex-col gap-4">
        <SectionHeading>{items.filter((it) => it.active).length} medios de pago</SectionHeading>
        <PaymentMethodsEditor items={items} categories={categories} isOwner={user.owner} />
      </section>

      <section className="flex flex-col gap-3">
        <SectionHeading
          help={
            <>
              Métodos de pago activos en VikRentCar (ej. &quot;Stripe&quot;, &quot;Transferencia de Banco&quot;). Se
              agregan solos con cada sincronización, no hay que cargarlos a mano. Asociá cada uno a uno o más medios de
              pago de Andes: si es a un único medio, la seña de esa reserva se importa a Caja ya confirmada; si no,
              queda pendiente de elegir el medio real.
            </>
          }
        >
          Métodos de pago de VikRentCar
        </SectionHeading>
        <WpPaymentMethodsEditor
          items={activeWp.map(toWpRow)}
          paymentMethods={items.map((m) => ({ id: m.id, name: m.name, active: m.active }))}
        />
        {inactiveWp.length > 0 && (
          <details className="rounded-lg border border-foreground/10 p-3">
            <summary className="cursor-pointer text-sm text-foreground/60">
              Ya no activos en VikRentCar ({inactiveWp.length})
            </summary>
            <div className="mt-2 mb-3 flex items-center gap-2">
              <p className="text-xs text-foreground/50">Nombres viejos de reservas anteriores.</p>
              <HelpTip>
                Se renombraron o desactivaron en VikRentCar. Se conservan porque las reservas anteriores todavía los
                traen. Si un método se renombró, sus asociaciones pasan solas al nombre nuevo.
              </HelpTip>
            </div>
            <WpPaymentMethodsEditor
              items={inactiveWp.map(toWpRow)}
              paymentMethods={items.map((m) => ({ id: m.id, name: m.name, active: m.active }))}
            />
          </details>
        )}
      </section>
    </div>
  );
}
