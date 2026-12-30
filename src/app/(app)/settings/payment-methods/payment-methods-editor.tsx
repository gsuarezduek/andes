"use client";

import { useState, useTransition } from "react";
import { unstable_rethrow } from "next/navigation";
import type { PaymentMethod, PaymentMethodOwnership, CommissionMode } from "@prisma/client";

/**
 * `PaymentMethod` tal como llega desde el servidor para este editor: los
 * campos `Decimal` de Prisma (`adjustmentPercent`, `commissionPercent`,
 * `commissionFixed`, `expenseCommissionPercent`, `expenseCommissionFixed`,
 * `balanceAdjustmentArs`, `balanceAdjustmentUsd`) ya vienen convertidos a
 * `number` en `page.tsx` antes de pasarlos a este Client Component — un
 * `Decimal` no es serializable a través del límite servidor/cliente (React lo
 * acepta igual porque `Decimal` tiene `toJSON()`, pero React logea "Only
 * plain objects can be passed to Client Components... Decimal objects are
 * not supported" en cada carga).
 */
export type PlainPaymentMethod = Omit<
  PaymentMethod,
  | "adjustmentPercent"
  | "optionalDiscountPercent"
  | "commissionPercent"
  | "commissionFixed"
  | "expenseCommissionPercent"
  | "expenseCommissionFixed"
  | "balanceAdjustmentArs"
  | "balanceAdjustmentUsd"
  | "balanceAdjustmentBtc"
> & {
  adjustmentPercent: number | null;
  optionalDiscountPercent: number | null;
  commissionPercent: number | null;
  commissionFixed: number | null;
  expenseCommissionPercent: number | null;
  expenseCommissionFixed: number | null;
  balanceAdjustmentArs: number;
  balanceAdjustmentUsd: number;
  balanceAdjustmentBtc: number;
};
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { HelpTip } from "@/components/ui/help-tip";
import { EditIcon } from "@/components/ui/icons";
import { TabBar } from "@/components/ui/tabs";
import { TextField, TextareaField, SelectField, compactControlClass } from "@/components/ui/fields";
import { PaymentMethodPicker } from "@/components/cash/payment-method-picker";
import { groupSubaccounts } from "@/lib/subaccount-order";
import { allowsOptionalDiscount, splitAccountPercent } from "@/lib/account-percent";
import { parseDecimal } from "@/lib/number-input";
import {
  togglePaymentMethod,
  deletePaymentMethod,
  movePaymentMethod,
  updatePaymentMethods,
  type PaymentMethodUpdateInput,
} from "./actions";

type Draft = {
  name: string;
  adjustmentPercent: string;
  optionalDiscountPercent: string;
  reference: string;
  ownership: PaymentMethodOwnership;
  requiresNote: boolean;
  isCash: boolean;
  isBitcoin: boolean;
  hasInvestmentFunds: boolean;
  yieldsOnBalance: boolean;
  autoInvoice: boolean;
  financeOnly: boolean;
  noBankReference: boolean;
  parentId: string | null;
  whatsappPhone: string;
  commissionPercent: string;
  commissionFixed: string;
  commissionCategoryId: string | null;
  expenseCommissionMode: CommissionMode;
  expenseCommissionPercent: string;
  expenseCommissionFixed: string;
  expenseCommissionCategoryId: string | null;
  accountExpenseCategoryId: string | null;
  balanceAdjustmentArs: string;
  balanceAdjustmentUsd: string;
  balanceAdjustmentBtc: string;
};

type CategoryOption = { id: string; name: string };

// Pedido del dueño (post v44): ocultar la caja "Ajuste de saldo" en cuentas
// PROPIAS — ya se usó una vez (Stripe) y no debería hacer falta de nuevo. El
// valor que ya está guardado en `PaymentMethod.balanceAdjustment{Ars,Usd}`
// sigue aplicándose al saldo igual (ver `getOwnAccountBalances`) — esto solo
// esconde el formulario para no tentar a cargarlo de nuevo ahí. Si hiciera
// falta, alcanza con volver a `true`. No aplica a asociados/proveedores (ver
// más abajo): ahí el mismo mecanismo sigue visible, para corregir cuentas
// corrientes desfasadas (v70) sin inventar una deuda ni un movimiento falso.
// Se reactivó temporalmente el 2026-10-09 para un segundo ajuste puntual de
// Stripe (ya cargado) — vuelve a `false`. Reactivado otra vez el 2026-11-09 para
// el saldo inicial de una cuenta nueva — y vuelto a `false` el 2026-11-25.
const SHOW_BALANCE_ADJUSTMENT = false;

/** Cuenta propia que debería tener CBU/CVU o alias y no lo tiene (mismo criterio que el aviso de Configuración, v239). */
function lacksBankReference(d: Draft): boolean {
  return d.ownership === "own" && !d.isBitcoin && !d.isCash && !d.noBankReference && d.reference.trim() === "";
}

function draftFrom(it: PlainPaymentMethod): Draft {
  return {
    name: it.name,
    adjustmentPercent: it.adjustmentPercent?.toString() ?? "",
    optionalDiscountPercent: it.optionalDiscountPercent?.toString() ?? "",
    reference: it.reference ?? "",
    ownership: it.ownership,
    requiresNote: it.requiresNote,
    isCash: it.isCash,
    isBitcoin: it.isBitcoin,
    hasInvestmentFunds: it.hasInvestmentFunds,
    yieldsOnBalance: it.yieldsOnBalance,
    autoInvoice: it.autoInvoice,
    financeOnly: it.financeOnly,
    noBankReference: it.noBankReference,
    parentId: it.parentId,
    whatsappPhone: it.whatsappPhone ?? "",
    commissionPercent: it.commissionPercent?.toString() ?? "",
    commissionFixed: it.commissionFixed?.toString() ?? "",
    commissionCategoryId: it.commissionCategoryId,
    expenseCommissionMode: it.expenseCommissionMode,
    expenseCommissionPercent: it.expenseCommissionPercent?.toString() ?? "",
    expenseCommissionFixed: it.expenseCommissionFixed?.toString() ?? "",
    expenseCommissionCategoryId: it.expenseCommissionCategoryId,
    accountExpenseCategoryId: it.accountExpenseCategoryId,
    balanceAdjustmentArs: Number(it.balanceAdjustmentArs) === 0 ? "" : it.balanceAdjustmentArs.toString(),
    balanceAdjustmentUsd: Number(it.balanceAdjustmentUsd) === 0 ? "" : it.balanceAdjustmentUsd.toString(),
    balanceAdjustmentBtc: Number(it.balanceAdjustmentBtc) === 0 ? "" : it.balanceAdjustmentBtc.toString(),
  };
}

function draftsEqual(a: Draft, b: Draft): boolean {
  return (
    a.name === b.name &&
    a.adjustmentPercent === b.adjustmentPercent &&
    a.optionalDiscountPercent === b.optionalDiscountPercent &&
    a.reference === b.reference &&
    a.ownership === b.ownership &&
    a.requiresNote === b.requiresNote &&
    a.isCash === b.isCash &&
    a.isBitcoin === b.isBitcoin &&
    a.hasInvestmentFunds === b.hasInvestmentFunds &&
    a.yieldsOnBalance === b.yieldsOnBalance &&
    a.autoInvoice === b.autoInvoice &&
    a.financeOnly === b.financeOnly &&
    a.noBankReference === b.noBankReference &&
    a.parentId === b.parentId &&
    a.whatsappPhone === b.whatsappPhone &&
    a.commissionPercent === b.commissionPercent &&
    a.commissionFixed === b.commissionFixed &&
    a.commissionCategoryId === b.commissionCategoryId &&
    a.expenseCommissionMode === b.expenseCommissionMode &&
    a.expenseCommissionPercent === b.expenseCommissionPercent &&
    a.expenseCommissionFixed === b.expenseCommissionFixed &&
    a.expenseCommissionCategoryId === b.expenseCommissionCategoryId &&
    a.accountExpenseCategoryId === b.accountExpenseCategoryId &&
    a.balanceAdjustmentArs === b.balanceAdjustmentArs &&
    a.balanceAdjustmentUsd === b.balanceAdjustmentUsd &&
    a.balanceAdjustmentBtc === b.balanceAdjustmentBtc
  );
}

/** Un "-10" tipeado en el % de una cuenta propia o de un asociado pasa al descuento opcional (v304, v306). */
function withOptionalDiscount(d: Draft): Draft {
  const adjustment = parseDecimal(d.adjustmentPercent);
  if (!allowsOptionalDiscount(d) || adjustment === undefined || adjustment >= 0) return d;
  const split = splitAccountPercent({
    ownership: d.ownership,
    isBitcoin: d.isBitcoin,
    adjustmentPercent: adjustment,
    optionalDiscountPercent: parseDecimal(d.optionalDiscountPercent) ?? null,
  });
  return { ...d, adjustmentPercent: "", optionalDiscountPercent: split.optionalDiscountPercent?.toString() ?? "" };
}

/**
 * Edición de medios de pago con un único botón "Guardar cambios" para todas
 * las filas modificadas (en vez de un botón por medio de pago). Cada fila
 * mantiene un "draft" local; al guardar se manda un solo batch a
 * `updatePaymentMethods`. Subir/bajar/activar/borrar siguen siendo acciones
 * instantáneas por fila (no pasan por el draft).
 *
 * Propias/Asociados/Proveedores van en pestañas (mismo patrón que
 * Movimientos/Proveedores/Caja fuerte en Caja) en vez de tres listas
 * apiladas — con muchos medios de pago, ir a uno puntual significaba mucho
 * scroll. Cada fila arranca colapsada (solo nombre + badges); "Editar" la
 * expande para ver/tocar los campos, incluida la "Cuenta principal" (misma
 * entidad con más de una cuenta real — ver comentario en el schema y
 * `src/lib/providers.ts`).
 *
 * Las desactivadas no van en las pestañas: están todas juntas, sin importar el
 * tipo, en "Cuentas desactivadas" al final (plegado; se abre solo al buscar
 * una por nombre), en gris (v299).
 */
export function PaymentMethodsEditor({
  items,
  categories,
  isOwner,
}: {
  items: PlainPaymentMethod[];
  categories: CategoryOption[];
  /** Solo el propietario puede marcar/desmarcar "Visible solo para Finanzas". */
  isOwner: boolean;
}) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>(() =>
    Object.fromEntries(items.map((it) => [it.id, draftFrom(it)])),
  );
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [activeTab, setActiveTab] = useState(0);

  // `items` cambia de referencia solo cuando llegan datos frescos del server
  // (tras crear/activar/borrar/mover/guardar — revalidatePath re-renderiza el
  // padre). Ajustamos los drafts durante el render (patrón de React para
  // derivar estado de props) en vez de con un efecto: agrega drafts para
  // altas nuevas y descarta los de bajas, sin pisar ediciones en curso de
  // otras filas (activar/desactivar/mover no tocan estos campos).
  const [prevItems, setPrevItems] = useState(items);
  if (items !== prevItems) {
    setPrevItems(items);
    setDrafts((prev) => {
      const next: Record<string, Draft> = {};
      for (const it of items) {
        next[it.id] = prev[it.id] ?? draftFrom(it);
      }
      return next;
    });
  }

  const dirtyIds = items
    .filter((it) => drafts[it.id] && !draftsEqual(drafts[it.id], draftFrom(it)))
    .map((it) => it.id);
  const invalidIds = dirtyIds.filter((id) => drafts[id].name.trim() === "");

  function setField<K extends keyof Draft>(id: string, field: K, value: Draft[K]) {
    setError(null);
    setDrafts((prev) => ({ ...prev, [id]: { ...prev[id], [field]: value } }));
  }

  function handleSaveAll() {
    setError(null);
    const saved = Object.fromEntries(dirtyIds.map((id) => [id, withOptionalDiscount(drafts[id])]));
    setDrafts((prev) => ({ ...prev, ...saved }));
    const updates: PaymentMethodUpdateInput[] = dirtyIds.map((id) => ({ id, ...saved[id] }));
    startTransition(async () => {
      try {
        await updatePaymentMethods(updates);
      } catch (err) {
        unstable_rethrow(err);
        setError(err instanceof Error ? err.message : "No se pudieron guardar los cambios. Probá de nuevo.");
      }
    });
  }

  const filtered = search.trim()
    ? items.filter((it) => it.name.toLowerCase().includes(search.trim().toLowerCase()))
    : items;
  const active = filtered.filter((it) => it.active);
  const inactive = filtered.filter((it) => !it.active);
  const groups = [
    { title: "Propias", items: active.filter((it) => it.ownership === "own") },
    { title: "Asociados", items: active.filter((it) => it.ownership === "associate") },
    { title: "Proveedores", items: active.filter((it) => it.ownership === "provider") },
    { title: "Varios", items: active.filter((it) => it.ownership === "misc") },
  ];
  const emptyLabel = search.trim() ? "Sin coincidencias." : "Sin medios de pago en este grupo.";

  return (
    <div className={`flex flex-col gap-4 ${dirtyIds.length > 0 ? "pb-16" : ""}`}>
      <input
        type="text"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Buscar medio de pago…"
        className={`${compactControlClass} w-full`}
      />
      <TabBar
        sections={groups.map((g) => `${g.title} (${g.items.length})`)}
        active={activeTab}
        onChange={setActiveTab}
      />
      <PaymentMethodGroup
        items={groups[activeTab].items}
        allItems={items}
        drafts={drafts}
        setField={setField}
        emptyLabel={emptyLabel}
        categories={categories}
        isOwner={isOwner}
      />

      {inactive.length > 0 && (
        <details
          // Al empezar o borrar una búsqueda vuelve a su estado inicial: abierto
          // si hay coincidencias acá, plegado si no se está buscando.
          key={search.trim() ? "search" : "all"}
          open={search.trim() !== "" || undefined}
          className="rounded-lg border border-foreground/10 p-3"
        >
          <summary className="cursor-pointer text-sm font-medium text-foreground/60">
            Cuentas desactivadas ({inactive.length})
          </summary>
          <div className="mt-2 mb-3 flex items-center gap-2">
            <p className="text-xs text-foreground/50">No se ofrecen al cargar un movimiento.</p>
            <HelpTip>
              Salen de Caja, pero sus movimientos y su historial se conservan. Para volver a usar una, tocá el lápiz y
              &quot;Activar&quot;: reaparece con su saldo. Si una cuenta tiene subcuentas, se desactivan una por una.
            </HelpTip>
          </div>
          <PaymentMethodGroup
            items={inactive}
            allItems={items}
            drafts={drafts}
            setField={setField}
            emptyLabel={emptyLabel}
            categories={categories}
            isOwner={isOwner}
          />
        </details>
      )}

      {dirtyIds.length > 0 && (
        <div className="fixed inset-x-0 bottom-0 z-40 border-t border-foreground/10 bg-background/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto flex max-w-lg flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-foreground/70">
              {dirtyIds.length} {dirtyIds.length === 1 ? "cambio sin guardar" : "cambios sin guardar"}
              {invalidIds.length > 0 && (
                <span className="ml-2 text-red-600">El nombre no puede quedar vacío</span>
              )}
            </span>
            <div className="flex items-center gap-3">
              {error && <span className="text-xs text-red-600">{error}</span>}
              <Button
                type="button"
                onClick={handleSaveAll}
                disabled={pending || invalidIds.length > 0}
                aria-busy={pending}
              >
                {pending ? "Guardando…" : "Guardar cambios"}
              </Button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function PaymentMethodGroup({
  items,
  allItems,
  drafts,
  setField,
  emptyLabel,
  categories,
  isOwner,
}: {
  items: PlainPaymentMethod[];
  allItems: PlainPaymentMethod[];
  drafts: Record<string, Draft>;
  setField: <K extends keyof Draft>(id: string, field: K, value: Draft[K]) => void;
  emptyLabel: string;
  categories: CategoryOption[];
  isOwner: boolean;
}) {
  if (items.length === 0) {
    return (
      <p className="rounded-lg border border-foreground/10 px-3 py-2 text-sm text-foreground/50">{emptyLabel}</p>
    );
  }
  // Cada subcuenta va pegada debajo de su principal y con sangría; subir/bajar
  // mueve solo entre "hermanas" (mismo nivel, misma principal).
  const rows = groupSubaccounts(items);
  return (
    <ul className="flex flex-col gap-3">
      {rows.map(({ item: it, isChild }) => {
        const draft = drafts[it.id];
        if (!draft) return null;
        const siblings = rows.filter((r) => r.isChild === isChild && (!isChild || r.item.parentId === it.parentId));
        return (
          <PaymentMethodRow
            key={it.id}
            item={it}
            allItems={allItems}
            draft={draft}
            setField={setField}
            categories={categories}
            isChild={isChild}
            isFirst={siblings[0]?.item.id === it.id}
            isLast={siblings[siblings.length - 1]?.item.id === it.id}
            isOwner={isOwner}
          />
        );
      })}
    </ul>
  );
}

function PaymentMethodRow({
  item,
  allItems,
  draft,
  setField,
  categories,
  isChild,
  isFirst,
  isLast,
  isOwner,
}: {
  item: PlainPaymentMethod;
  allItems: PlainPaymentMethod[];
  draft: Draft;
  setField: <K extends keyof Draft>(id: string, field: K, value: Draft[K]) => void;
  categories: CategoryOption[];
  isChild: boolean;
  isFirst: boolean;
  isLast: boolean;
  isOwner: boolean;
}) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deleting, startDelete] = useTransition();
  const [expanded, setExpanded] = useState(false);
  const [commissionTab, setCommissionTab] = useState(0);
  const isDirty = !draftsEqual(draft, draftFrom(item));
  // En estas cuentas un descuento va aparte, como opcional (v304, v306).
  const surchargeOnly = draft.ownership === "own" || draft.ownership === "associate";

  const children = allItems.filter((i) => i.parentId === item.id);
  const parentName = draft.parentId ? allItems.find((i) => i.id === draft.parentId)?.name : undefined;
  // Candidatas a "cuenta principal": mismo tipo de cuenta, no es ella misma,
  // y no es a su vez una subcuenta (jerarquía de un solo nivel). Una
  // desactivada no se ofrece, salvo que ya sea la elegida.
  const parentCandidates = allItems.filter(
    (i) =>
      i.ownership === draft.ownership && i.id !== item.id && !i.parentId && (i.active || i.id === draft.parentId),
  );

  function handleDelete() {
    setDeleteError(null);
    startDelete(async () => {
      try {
        await deletePaymentMethod(item.id);
      } catch (err) {
        unstable_rethrow(err);
        setConfirmDelete(false);
        setDeleteError(err instanceof Error ? err.message : "No se pudo borrar.");
      }
    });
  }

  if (confirmDelete) {
    return (
      <li className={`flex flex-col gap-2 rounded-xl border border-red-500/30 bg-red-500/5 p-3 ${isChild ? "ml-6" : ""}`}>
        <p className="text-sm text-red-700 dark:text-red-400">
          ¿Borrar &quot;{item.name}&quot;? No se puede deshacer.
        </p>
        <div className="flex items-center gap-3">
          <button type="button" onClick={() => setConfirmDelete(false)} className="text-xs text-foreground/50" disabled={deleting}>
            Cancelar
          </button>
          <button
            type="button"
            onClick={handleDelete}
            disabled={deleting}
            className="rounded-md bg-red-600 px-2.5 py-1 text-xs font-medium text-white disabled:opacity-60"
          >
            {deleting ? "Borrando…" : "Sí, borrar"}
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className={`flex flex-col gap-2 rounded-xl border p-3 ${isChild ? "ml-6 border-foreground/10 border-l-4 border-l-foreground/25 bg-foreground/[0.02]" : "border-foreground/10"}`}>
      <div className="flex items-center gap-2">
        {item.active && (
          <div className="flex flex-col">
            <form action={movePaymentMethod.bind(null, item.id, "up")}>
              <button
                disabled={isFirst}
                className="px-1 text-xs text-foreground/50 disabled:opacity-30"
                aria-label="Subir"
              >
                ▲
              </button>
            </form>
            <form action={movePaymentMethod.bind(null, item.id, "down")}>
              <button
                disabled={isLast}
                className="px-1 text-xs text-foreground/50 disabled:opacity-30"
                aria-label="Bajar"
              >
                ▼
              </button>
            </form>
          </div>
        )}
        <span
          className={`flex min-w-0 flex-1 items-center gap-1.5 text-sm font-medium ${item.active ? "" : "text-foreground/50"}`}
        >
          <span className="min-w-0 truncate">
            {isChild && <span className="mr-1 text-foreground/40">↳</span>}
            {item.name}
          </span>
          <AdjustmentTag value={draft.adjustmentPercent} />
          {allowsOptionalDiscount(draft) && (
            <OptionalDiscountTag value={draft.optionalDiscountPercent} />
          )}
        </span>
        {isDirty && <Badge tone="amber">Sin guardar</Badge>}
        {draft.ownership === "provider" && <Badge tone="blue">Proveedor</Badge>}
        {draft.ownership === "associate" && <Badge tone="neutral">Asociado</Badge>}
        {draft.ownership === "misc" && <Badge tone="violet">Varios</Badge>}
        {draft.isCash && <Badge tone="emerald">Billetera</Badge>}
        {draft.ownership === "own" && draft.isBitcoin && <Badge tone="orange">Bitcoin</Badge>}
        {draft.hasInvestmentFunds && <Badge tone="violet">Fondos</Badge>}
        {draft.ownership === "own" && !draft.isBitcoin && draft.yieldsOnBalance && <Badge tone="violet">Rinde</Badge>}
        {draft.ownership === "own" && draft.autoInvoice && <Badge tone="blue">Factura</Badge>}
        {draft.financeOnly && <Badge tone="orange">Solo Finanzas</Badge>}
        {lacksBankReference(draft) && item.active && <Badge tone="amber">Sin CBU/alias</Badge>}
        {draft.requiresNote && <Badge tone="orange">Requiere aclaración</Badge>}
        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          title={expanded ? "Ocultar detalle" : "Editar"}
          aria-label={expanded ? "Ocultar detalle" : "Editar"}
          aria-expanded={expanded}
          className={`shrink-0 rounded-md p-1.5 transition-colors hover:bg-foreground/5 ${expanded ? "text-foreground" : "text-foreground/50"}`}
        >
          <EditIcon />
        </button>
      </div>
      {parentName && (
        <p className="text-xs text-foreground/50">
          Subcuenta de <span className="font-medium text-foreground/70">{parentName}</span> — sus cálculos se
          suman ahí.
        </p>
      )}
      {children.length > 0 && (
        <p className="text-xs text-foreground/50">
          Cuenta principal de {children.length === 1 ? "1 subcuenta" : `${children.length} subcuentas`}:{" "}
          {children.map((c) => c.name).join(", ")}.
        </p>
      )}

      {expanded && (
        <>
          <div className="flex items-center gap-3">
            <form action={togglePaymentMethod.bind(null, item.id)}>
              <button className="rounded-md px-2 py-1 text-xs font-medium text-foreground/60 hover:bg-foreground/5">
                {item.active ? "Desactivar" : "Activar"}
              </button>
            </form>
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="rounded-md px-2 py-1 text-xs font-medium text-red-600 hover:bg-red-500/10"
            >
              Borrar
            </button>
          </div>
          {deleteError && <p className="text-xs text-red-600">{deleteError}</p>}
          <div className="flex flex-col gap-2">
            <div className="grid grid-cols-2 gap-2">
              <TextField
                id={`name-${item.id}`}
                label="Nombre"
                value={draft.name}
                onChange={(e) => setField(item.id, "name", e.target.value)}
              />
              <TextField
                id={`adjustmentPercent-${item.id}`}
                label={surchargeOnly ? "% de recargo" : "% recargo/descuento"}
                value={draft.adjustmentPercent}
                onChange={(e) => setField(item.id, "adjustmentPercent", e.target.value)}
                type="text"
                inputMode="decimal"
                placeholder={surchargeOnly ? "Se aplica siempre" : "Ej. 10 o -5"}
              />
            </div>
            {allowsOptionalDiscount(draft) && (
              <TextField
                id={`optionalDiscountPercent-${item.id}`}
                label="% de descuento opcional"
                hint="Nunca se aplica solo: al cargar un pago de un alquiler con esta cuenta aparece una casilla para marcarlo. Vacío = no se ofrece."
                value={draft.optionalDiscountPercent}
                onChange={(e) => setField(item.id, "optionalDiscountPercent", e.target.value)}
                type="text"
                inputMode="decimal"
                placeholder="Ej. 10"
              />
            )}
            <TextareaField
              id={`reference-${item.id}`}
              label="Referencia (alias/CVU)"
              hint="Interna — se le muestra al empleado, nunca sale en el acta."
              value={draft.reference}
              onChange={(e) => setField(item.id, "reference", e.target.value)}
              rows={2}
            />
            {draft.ownership === "own" && !draft.isBitcoin && !draft.isCash && (
              <label className="flex items-start gap-2 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={draft.noBankReference}
                  onChange={(e) => setField(item.id, "noBankReference", e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  No usa CBU/CVU ni alias
                  <span className="block text-xs text-foreground/60">
                    Cuenta del exterior, Stripe, PayPal… Sin esto, una cuenta propia sin referencia aparece en el aviso
                    de Configuración: con el CBU/CVU o el alias cargado, el bot reconoce los comprobantes a esta cuenta.
                  </span>
                </span>
              </label>
            )}
            <SelectField
              id={`ownership-${item.id}`}
              label="Tipo de cuenta"
              hint="Asociado/Proveedor habilitan cuenta corriente (deuda) en Caja. Varios es un destino de egresos sueltos, sin cuenta corriente."
              value={draft.ownership}
              onChange={(e) => setField(item.id, "ownership", e.target.value as PaymentMethodOwnership)}
            >
              <option value="own">Propia</option>
              <option value="associate">Asociado</option>
              <option value="provider">Proveedor</option>
              <option value="misc">Varios</option>
            </SelectField>
            {(draft.ownership === "associate" || draft.ownership === "provider") && (
              <TextField
                id={`whatsappPhone-${item.id}`}
                label="Teléfono de WhatsApp"
                hint='Opcional — si tenés una conversación con este número en /whatsapp, su tarjeta acá muestra un link "Ver WhatsApp".'
                value={draft.whatsappPhone}
                onChange={(e) => setField(item.id, "whatsappPhone", e.target.value)}
                placeholder="Ej: 5492611234567"
              />
            )}
            {/* Subcuentas: solo asociados/proveedores tienen cuenta corriente
                que agrupar (ver comentario en el schema) — own/misc no. */}
            {(draft.ownership === "associate" || draft.ownership === "provider") &&
              (children.length > 0 ? (
                <p className="rounded-lg border border-foreground/10 bg-foreground/5 px-3 py-2 text-xs text-foreground/60">
                  Ya es cuenta principal de {children.length === 1 ? "otra cuenta" : "otras cuentas"} — desvinculalas
                  primero para poder convertir esta en subcuenta de otra.
                </p>
              ) : (
                <PaymentMethodPicker
                  id={`parentId-${item.id}`}
                  label="Cuenta principal"
                  hint="Opcional — para unificar los cálculos con otra cuenta de la misma entidad (ej. dos cuentas del mismo proveedor)."
                  options={parentCandidates}
                  value={draft.parentId ?? ""}
                  onChange={(id) => setField(item.id, "parentId", id || null)}
                  placeholder="Sin cuenta principal — buscar…"
                />
              ))}
            {/* Categoría del gasto en Reportes: solo la cuenta principal (las
                subcuentas heredan) — ver `PaymentMethod.accountExpenseCategoryId`. */}
            {(draft.ownership === "associate" || draft.ownership === "provider") &&
              (draft.parentId ? (
                <p className="rounded-lg border border-foreground/10 bg-foreground/5 px-3 py-2 text-xs text-foreground/60">
                  Categoría del gasto: usa la de su cuenta principal
                  {parentName ? ` (${parentName})` : ""}.
                </p>
              ) : (
                <SelectField
                  id={`accountExpenseCategoryId-${item.id}`}
                  label="Categoría del gasto"
                  hint='Con esta categoría cuenta Reportes lo que se le paga a esta cuenta: lo que el cliente le paga directo (suma como ingreso y como egreso) y los pagos que le hacemos. Se precarga en "+ Pago" y se puede cambiar. Las subcuentas usan esta.'
                  value={draft.accountExpenseCategoryId ?? ""}
                  onChange={(e) => setField(item.id, "accountExpenseCategoryId", e.target.value || null)}
                >
                  <option value="">Egresos vía cuentas corrientes</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </SelectField>
              ))}
            {draft.ownership === "own" && !draft.isBitcoin && (
              <div className="flex flex-col gap-2 rounded-lg border border-foreground/10 p-3">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-foreground/80">Comisiones</p>
                  <HelpTip>
                    {commissionTab === 0 ? (
                      <>
                        Cada ingreso en esta cuenta genera solo un egreso por la comisión, de la misma cuenta. Puede
                        ser un porcentaje, un monto fijo (en pesos — no se aplica a ingresos en dólares) o ambos. No
                        aplica a garantías ni a ingresos anteriores.
                      </>
                    ) : (
                      <>
                        Cada egreso de esta cuenta (ej. una transferencia saliente con costo) genera solo un egreso
                        extra por la comisión, con su categoría. No aplica a garantías ni es retroactivo.
                      </>
                    )}
                  </HelpTip>
                </div>
                <TabBar
                  sections={["Comisión por ingreso", "Comisión por egreso"]}
                  active={commissionTab}
                  onChange={setCommissionTab}
                />
                {commissionTab === 0 ? (
                  <>
                    <div className="grid grid-cols-2 gap-2">
                      <TextField
                        id={`commissionPercent-${item.id}`}
                        label="% del monto"
                        type="text"
                        inputMode="decimal"
                        placeholder="Ej. 3,5"
                        value={draft.commissionPercent}
                        onChange={(e) => setField(item.id, "commissionPercent", e.target.value)}
                      />
                      <TextField
                        id={`commissionFixed-${item.id}`}
                        label="Monto fijo"
                        type="text"
                        inputMode="decimal"
                        prefix="$"
                        placeholder="Ej. 100"
                        value={draft.commissionFixed}
                        onChange={(e) => setField(item.id, "commissionFixed", e.target.value)}
                      />
                    </div>
                    <SelectField
                      id={`commissionCategoryId-${item.id}`}
                      label="Categoría del egreso"
                      hint="Opcional — la categoría de gasto con la que se registra la comisión (ej. Comisiones)."
                      value={draft.commissionCategoryId ?? ""}
                      onChange={(e) => setField(item.id, "commissionCategoryId", e.target.value || null)}
                    >
                      <option value="">Sin categoría</option>
                      {categories.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </SelectField>
                  </>
                ) : (
                  <>
                    <SelectField
                      id={`expenseCommissionMode-${item.id}`}
                      label="Modo"
                      value={draft.expenseCommissionMode}
                      onChange={(e) =>
                        setField(item.id, "expenseCommissionMode", e.target.value as Draft["expenseCommissionMode"])
                      }
                    >
                      <option value="none">Sin comisión</option>
                      <option value="same">Copiar de Ingreso</option>
                      <option value="custom">Personalizada</option>
                    </SelectField>
                    {draft.expenseCommissionMode === "same" && (
                      <p className="rounded-lg border border-foreground/10 bg-foreground/5 px-3 py-2 text-xs text-foreground/60">
                        Usa en vivo lo de &quot;Comisión por ingreso&quot;: {draft.commissionPercent || "0"}%
                        {draft.commissionFixed ? ` + $${draft.commissionFixed}` : ""} — categoría &quot;
                        {categories.find((c) => c.id === draft.commissionCategoryId)?.name ?? "Sin categoría"}
                        &quot;. Si cambiás esos valores, la comisión por egreso los sigue sola.
                      </p>
                    )}
                    {draft.expenseCommissionMode === "custom" && (
                      <>
                        <div className="grid grid-cols-2 gap-2">
                          <TextField
                            id={`expenseCommissionPercent-${item.id}`}
                            label="% del monto"
                            type="text"
                            inputMode="decimal"
                            placeholder="Ej. 3,5"
                            value={draft.expenseCommissionPercent}
                            onChange={(e) => setField(item.id, "expenseCommissionPercent", e.target.value)}
                          />
                          <TextField
                            id={`expenseCommissionFixed-${item.id}`}
                            label="Monto fijo"
                            type="text"
                            inputMode="decimal"
                            prefix="$"
                            placeholder="Ej. 100"
                            value={draft.expenseCommissionFixed}
                            onChange={(e) => setField(item.id, "expenseCommissionFixed", e.target.value)}
                          />
                        </div>
                        <SelectField
                          id={`expenseCommissionCategoryId-${item.id}`}
                          label="Categoría del egreso"
                          hint="Opcional — la categoría de gasto con la que se registra la comisión (ej. Comisiones)."
                          value={draft.expenseCommissionCategoryId ?? ""}
                          onChange={(e) => setField(item.id, "expenseCommissionCategoryId", e.target.value || null)}
                        >
                          <option value="">Sin categoría</option>
                          {categories.map((c) => (
                            <option key={c.id} value={c.id}>
                              {c.name}
                            </option>
                          ))}
                        </SelectField>
                      </>
                    )}
                  </>
                )}
              </div>
            )}
            {draft.ownership === "own" && draft.isBitcoin && (
              <div className="flex flex-col gap-2 rounded-lg border border-orange-500/30 p-3">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-foreground/80">Saldo inicial</p>
                  <HelpTip>
                    Los BTC que ya había en esta cuenta antes de cargar compras o ventas en Andes, y cuánto se puso en
                    pesos o dólares para tenerlos (es lo que se muestra como &quot;Aportado&quot;, no suma al saldo
                    disponible). Las compras y ventas siguientes se cargan con &quot;Mover entre cuentas&quot;.
                  </HelpTip>
                </div>
                <TextField
                  id={`balanceAdjustmentBtc-${item.id}`}
                  label="BTC iniciales"
                  type="text"
                  inputMode="decimal"
                  prefix="₿"
                  placeholder="Ej. 0,375"
                  value={draft.balanceAdjustmentBtc}
                  onChange={(e) => setField(item.id, "balanceAdjustmentBtc", e.target.value)}
                />
                <div className="grid grid-cols-2 gap-2">
                  <TextField
                    id={`balanceAdjustmentArs-${item.id}`}
                    label="Aportado ARS"
                    type="text"
                    inputMode="decimal"
                    prefix="$"
                    value={draft.balanceAdjustmentArs}
                    onChange={(e) => setField(item.id, "balanceAdjustmentArs", e.target.value)}
                  />
                  <TextField
                    id={`balanceAdjustmentUsd-${item.id}`}
                    label="Aportado USD"
                    type="text"
                    inputMode="decimal"
                    prefix="US$"
                    value={draft.balanceAdjustmentUsd}
                    onChange={(e) => setField(item.id, "balanceAdjustmentUsd", e.target.value)}
                  />
                </div>
              </div>
            )}
            {((draft.ownership === "own" && !draft.isBitcoin && SHOW_BALANCE_ADJUSTMENT) ||
              draft.ownership === "associate" ||
              draft.ownership === "provider") && (
              <div className="flex flex-col gap-2 rounded-lg border border-foreground/10 p-3">
                <div className="flex items-center gap-2">
                  <p className="text-sm font-medium text-foreground/80">Ajuste de saldo</p>
                  <HelpTip>
                    Corrección manual, por única vez, para alinear el saldo que muestra Andes con el real (ej. al dar
                    de alta una cuenta que ya venía operando, o para dejar en $0 una cuenta corriente desfasada de
                    antes de llevarla por Andes). Se suma directo al saldo — no genera un movimiento ni queda en el
                    historial. Fijate el saldo actual en Caja antes de cargar el ajuste: para dejarlo en $0, el ajuste
                    es el saldo actual con el signo invertido.
                  </HelpTip>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <TextField
                    id={`balanceAdjustmentArs-${item.id}`}
                    label="Ajuste ARS"
                    type="text"
                    inputMode="decimal"
                    prefix="$"
                    placeholder="Ej. 1000 o -500"
                    value={draft.balanceAdjustmentArs}
                    onChange={(e) => setField(item.id, "balanceAdjustmentArs", e.target.value)}
                  />
                  <TextField
                    id={`balanceAdjustmentUsd-${item.id}`}
                    label="Ajuste USD"
                    type="text"
                    inputMode="decimal"
                    prefix="$"
                    placeholder="Ej. 100 o -50"
                    value={draft.balanceAdjustmentUsd}
                    onChange={(e) => setField(item.id, "balanceAdjustmentUsd", e.target.value)}
                  />
                </div>
              </div>
            )}
            <label className="flex items-center gap-2 text-sm text-foreground/80">
              <input
                type="checkbox"
                checked={draft.requiresNote}
                onChange={(e) => setField(item.id, "requiresNote", e.target.checked)}
                className="h-4 w-4"
              />
              Requiere aclaración (a dónde fue el pago)
            </label>
            {!draft.isBitcoin && (
              <label className="flex items-center gap-2 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={draft.isCash}
                  onChange={(e) => setField(item.id, "isCash", e.target.checked)}
                  className="h-4 w-4"
                />
                Es efectivo físico (cuenta para el saldo de Billetera, en Caja)
              </label>
            )}
            {draft.ownership === "own" && (
              <label className="flex items-start gap-2 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={draft.isBitcoin}
                  onChange={(e) => setField(item.id, "isBitcoin", e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  Es una cuenta Bitcoin
                  <span className="block text-xs text-foreground/60">
                    El saldo se lleva en BTC y se muestra aparte en Saldos (no suma a la plata disponible). Solo se
                    mueve con &quot;Mover entre cuentas&quot; (comprar o vender BTC); no admite ingresos ni egresos.
                  </span>
                </span>
              </label>
            )}
            {draft.ownership === "own" && !draft.isBitcoin && (
              <label className="flex items-center gap-2 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={draft.hasInvestmentFunds}
                  onChange={(e) => setField(item.id, "hasInvestmentFunds", e.target.checked)}
                  className="h-4 w-4"
                />
                Tiene fondos de inversión
              </label>
            )}
            {draft.ownership === "own" && !draft.isBitcoin && (
              <label className="flex items-start gap-2 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={draft.yieldsOnBalance}
                  onChange={(e) => setField(item.id, "yieldsOnBalance", e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  Rinde sobre el saldo
                  <span className="block text-xs text-foreground/60">
                    Todo el saldo disponible genera rendimientos, sin un fondo aparte (ej. Mercado Pago). Habilita
                    «Cargar rendimiento» en Caja → Saldos: suma al saldo y al Neto de Reportes, no es un ingreso.
                  </span>
                </span>
              </label>
            )}
            {draft.ownership === "own" && !draft.isBitcoin && (
              <label className="flex items-start gap-2 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={draft.autoInvoice}
                  onChange={(e) => setField(item.id, "autoInvoice", e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  Facturar automáticamente
                  <span className="block text-xs text-foreground/60">
                    Todo ingreso que entre a esta cuenta va solo a Caja → Facturación (ej. Mercado Pago, tarjetas).
                    Rige para lo que se cargue desde ahora, no para lo anterior.
                  </span>
                </span>
              </label>
            )}
            {draft.ownership === "own" && isOwner && (
              <label className="flex items-start gap-2 text-sm text-foreground/80">
                <input
                  type="checkbox"
                  checked={draft.financeOnly}
                  onChange={(e) => setField(item.id, "financeOnly", e.target.checked)}
                  className="mt-0.5 h-4 w-4"
                />
                <span>
                  Visible solo para Finanzas
                  <span className="block text-xs text-foreground/60">
                    Se oculta para cualquiera que no sea Finanzas, Socio o el propietario — en
                    Configuración, en Saldos y en cualquier selector de medio de pago de la app.
                  </span>
                </span>
              </label>
            )}
          </div>
        </>
      )}
    </li>
  );
}

/** Descuento que se marca pago por pago: «−10% opcional». */
function OptionalDiscountTag({ value }: { value: string }) {
  const n = parseDecimal(value);
  if (!n || n < 0) return null;
  return (
    <span className="shrink-0 rounded bg-foreground/5 px-1.5 py-0.5 text-xs font-medium tabular-nums text-foreground/60">
      −{n.toLocaleString("es-AR", { maximumFractionDigits: 2 })}% opcional
    </span>
  );
}

/**
 * Recargo/descuento del medio, al lado del nombre (ej. "+10%" / "−5%"). Lee el
 * borrador, así refleja lo que se está tipeando antes de guardar. Vacío o 0 →
 * no muestra nada.
 */
function AdjustmentTag({ value }: { value: string }) {
  const n = Number(value.replace(",", "."));
  if (!value.trim() || !Number.isFinite(n) || n === 0) return null;
  const label = `${n > 0 ? "+" : "−"}${Math.abs(n).toLocaleString("es-AR", { maximumFractionDigits: 2 })}%`;
  return (
    <span
      title={n > 0 ? "Recargo" : "Descuento"}
      className={`shrink-0 rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums ${
        n > 0
          ? "bg-amber-500/10 text-amber-700 dark:text-amber-400"
          : "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
      }`}
    >
      {label}
    </span>
  );
}
