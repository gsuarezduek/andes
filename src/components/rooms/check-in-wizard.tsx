"use client";

import { HelpTip } from "@/components/ui/help-tip";
import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FormError, SelectField, TextField, TextareaField } from "@/components/ui/fields";
import { Row } from "@/components/ui/row";
import { CameraIcon, CloseIcon, GalleryIcon } from "@/components/ui/icons";
import { SignatureCanvas, type SignaturePadHandle } from "@/components/inspection/signature-canvas";
import { newId } from "@/components/inspection/wizard/new-id";
import { PaymentMethodPicker, type PaymentMethodPickerOption } from "@/components/cash/payment-method-picker";
import {
  PaymentAmountFields,
  buildPayment,
  emptyPaymentAmount,
  isPaymentAmountReady,
  type PaymentAmountState,
} from "@/components/cash/payment-amount-fields";
import { compressImage, uploadMedia } from "@/lib/client/media";
import { thumbUrl } from "@/lib/media-url";
import { dropUpload, enqueueUpload, onQueueEvent, pendingForDraft, processQueue, clearDraftUploads } from "@/lib/client/upload-queue";
import { formatMoney } from "@/lib/contract";
import type { Currency } from "@/lib/currency";
import type { ResolvedContract } from "@/lib/contract-text";
import { roomCheckInDictionary } from "@/lib/i18n/room-checkin";
import type { Locale } from "@/lib/i18n";
import {
  CHECK_IN_STEPS,
  cardLast4,
  validateCheckInStep,
  type CheckInDraft,
} from "@/lib/rooms/check-in";
import { saveRoomCheckIn } from "@/app/(app)/rooms/check-in-actions";

type Method = PaymentMethodPickerOption & { requiresNote: boolean; adjustmentPercent?: number };

export type CheckInWizardProps = {
  bookingId: string;
  roomId: string;
  roomName: string;
  roomAddress: string | null;
  checkInTime: string;
  checkOutTime: string;
  /** "DD/MM/AAAA" */
  startLabel: string;
  endLabel: string;
  nights: number;
  currency: Currency;
  total: number;
  paid: number;
  guestName: string;
  inventoryItems: string[];
  contract: ResolvedContract;
  paymentMethods: Method[];
  usdRate: number | null;
};

const CARD_BRANDS = ["Visa", "Mastercard", "American Express", "Cabal", "Naranja", "Otra"];

function initialDraft(p: CheckInWizardProps): CheckInDraft {
  return {
    draftId: newId(),
    language: "es",
    guestName: p.guestName,
    guestDocNumber: "",
    guestNationality: "",
    guestAddress: "",
    guestCountry: "",
    guestPhone: "",
    guestEmail: "",
    emergencyContact: "",
    documents: [],
    inventory: p.inventoryItems.map((label) => ({ label, ok: null })),
    inventoryNotes: "",
    cardBrand: "",
    cardDigits: "",
    signerName: "",
    accepted: false,
  };
}

/**
 * Ficha de ingreso de una estadía (check-in), un paso por pantalla: huésped
 * (con fotos del documento), inventario, pago/garantía y firma. El borrador
 * se autoguarda en el dispositivo y las fotos suben en segundo plano por la
 * misma cola persistente que la entrega de autos.
 */
export function CheckInWizard(props: CheckInWizardProps) {
  const router = useRouter();
  const storageKey = `andes:room-checkin:${props.bookingId}`;
  const [draft, setDraft] = useState<CheckInDraft>(() => initialDraft(props));
  const [step, setStep] = useState(0);
  const [error, setError] = useState<string>();
  const [saving, startSaving] = useTransition();
  const sigRef = useRef<SignaturePadHandle>(null);

  // Garantía (no se autoguarda: es plata, se vuelve a cargar si se recarga la página).
  const [takeGuarantee, setTakeGuarantee] = useState(false);
  const [methodId, setMethodId] = useState("");
  const [amount, setAmount] = useState<PaymentAmountState>(emptyPaymentAmount(props.usdRate));
  const [methodNote, setMethodNote] = useState("");
  const method = props.paymentMethods.find((m) => m.id === methodId);

  const patch = (p: Partial<CheckInDraft>) => setDraft((d) => ({ ...d, ...p }));
  const t = roomCheckInDictionary(draft.language);
  const contract = props.contract.texts[draft.language];
  const current = CHECK_IN_STEPS[step];

  // Restaurar el borrador guardado en el dispositivo (y las fotos que quedaron en cola).
  useEffect(() => {
    let draftId: string | undefined;
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const saved = JSON.parse(raw) as Partial<CheckInDraft>;
        draftId = saved.draftId;
        // eslint-disable-next-line react-hooks/set-state-in-effect
        setDraft((d) => ({
          ...d,
          ...saved,
          accepted: false,
          signatureKey: undefined,
          documents: (saved.documents ?? []).filter((x) => x.key).map((x) => ({ ...x, preview: thumbUrl(x.key!) })),
          // El inventario de la habitación manda; de lo guardado solo se conserva lo ya tildado.
          inventory: d.inventory.map((i) => ({
            label: i.label,
            ok: saved.inventory?.find((s) => s.label === i.label)?.ok ?? null,
          })),
        }));
      }
    } catch {
      /* ignorar */
    }
    if (draftId) {
      pendingForDraft(draftId).then((recs) => {
        if (recs.length === 0) return;
        setDraft((d) => {
          const have = new Set(d.documents.map((x) => x.id));
          const docs = recs
            .filter((r) => r.kind === "document" && !have.has(r.id))
            .map((r) => ({ id: r.id, status: "queued" as const, preview: URL.createObjectURL(r.blob) }));
          return { ...d, documents: [...d.documents, ...docs] };
        });
        void processQueue();
      });
    }
  }, [storageKey]);

  useEffect(() => {
    const serializable = { ...draft, documents: draft.documents.filter((x) => x.key).map((x) => ({ ...x, preview: "" })) };
    try {
      localStorage.setItem(storageKey, JSON.stringify(serializable));
    } catch {
      /* cuota llena */
    }
  }, [draft, storageKey]);

  useEffect(
    () =>
      onQueueEvent((e) => {
        setDraft((d) => {
          if (!d.documents.some((x) => x.id === e.id)) return d;
          const status = e.status === "done" ? "done" : e.status;
          return {
            ...d,
            documents: d.documents.map((x) =>
              x.id === e.id ? { ...x, status, ...(e.status === "done" ? { key: e.key, preview: thumbUrl(e.key) } : {}) } : x,
            ),
          };
        });
      }),
    [],
  );

  async function addDocument(files: FileList | null) {
    if (!files) return;
    for (const file of Array.from(files)) {
      const id = newId();
      setDraft((d) => ({ ...d, documents: [...d.documents, { id, status: "uploading", preview: URL.createObjectURL(file) }] }));
      const blob = await compressImage(file);
      void enqueueUpload({ id, draftId: draft.draftId, kind: "document", slot: `document:guest`, blob });
    }
  }

  function removeDocument(id: string) {
    void dropUpload(id);
    patch({ documents: draft.documents.filter((x) => x.id !== id) });
  }

  const guaranteePayment =
    takeGuarantee && method ? buildPayment(method, amount, { note: methodNote, isGuarantee: true }) : null;

  function next() {
    const err = validateCheckInStep(current, draft);
    if (err) return setError(err);
    if (current === "Pago" && takeGuarantee && !guaranteePayment) {
      return setError(method ? "Completá el importe de la garantía." : "Elegí el medio de pago de la garantía.");
    }
    setError(undefined);
    setStep((s) => Math.min(CHECK_IN_STEPS.length - 1, s + 1));
    window.scrollTo({ top: 0 });
  }

  function back() {
    setError(undefined);
    setStep((s) => Math.max(0, s - 1));
  }

  const docsPending = draft.documents.some((x) => x.status === "uploading" || x.status === "queued");

  function confirm() {
    const err = validateCheckInStep("Firma", draft);
    if (err) return setError(err);
    const pad = sigRef.current;
    if (!pad || pad.isEmpty()) return setError("Falta la firma del huésped.");
    if (docsPending) return setError("Esperá a que terminen de subir las fotos del documento.");
    const documentKeys = draft.documents.map((x) => x.key).filter((k): k is string => Boolean(k));
    setError(undefined);
    startSaving(async () => {
      let signatureKey: string;
      try {
        const blob = await (await fetch(pad.toDataURL())).blob();
        signatureKey = await uploadMedia({ draftId: draft.draftId, kind: "signature", blob });
      } catch {
        setError("No se pudo subir la firma (¿sin señal?). Probá de nuevo en un momento.");
        return;
      }
      const res = await saveRoomCheckIn(props.bookingId, {
        draftId: draft.draftId,
        language: draft.language,
        guestName: draft.guestName,
        guestDocNumber: draft.guestDocNumber,
        guestNationality: draft.guestNationality,
        guestAddress: draft.guestAddress,
        guestCountry: draft.guestCountry,
        guestPhone: draft.guestPhone,
        guestEmail: draft.guestEmail,
        emergencyContact: draft.emergencyContact,
        documentKeys,
        inventory: draft.inventory.map((i) => ({ label: i.label, ok: i.ok === true })),
        inventoryNotes: draft.inventoryNotes,
        cardBrand: draft.cardDigits.trim() ? draft.cardBrand : "",
        cardLast4: cardLast4(draft.cardDigits),
        guarantee: guaranteePayment,
        contractVersionId: props.contract.versionId,
        signatureKey,
        signerName: draft.signerName,
      }).catch(() => ({ error: "No se pudo guardar (¿sin señal?). Probá de nuevo." }) as { id?: string; error?: string });
      if (res.error || !res.id) {
        setError(res.error ?? "No se pudo guardar el ingreso.");
        return;
      }
      try {
        localStorage.removeItem(storageKey);
      } catch {
        /* ignorar */
      }
      void clearDraftUploads(draft.draftId);
      router.replace(`/rooms/${props.roomId}/bookings/${props.bookingId}?checkin=1`);
      router.refresh();
    });
  }

  const balance = Math.max(0, props.total - props.paid);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex gap-1.5" aria-hidden>
        {CHECK_IN_STEPS.map((s, i) => (
          <span key={s} className={`h-1.5 flex-1 rounded-full ${i <= step ? "bg-foreground" : "bg-foreground/15"}`} />
        ))}
      </div>
      <p className="text-sm text-foreground/60">
        Paso {step + 1} de {CHECK_IN_STEPS.length} · <span className="font-medium text-foreground">{current}</span>
      </p>

      {current === "Huésped" && (
        <div className="flex flex-col gap-4">
          <LanguageToggle value={draft.language} onChange={(language) => patch({ language })} />
          <TextField id="guestName" label="Nombre y apellido" value={draft.guestName} onChange={(e) => patch({ guestName: e.target.value })} autoComplete="off" />
          <div className="grid grid-cols-2 gap-3">
            <TextField id="guestDoc" label="DNI / Pasaporte" value={draft.guestDocNumber} onChange={(e) => patch({ guestDocNumber: e.target.value })} autoComplete="off" />
            <TextField id="guestNationality" label="Nacionalidad" value={draft.guestNationality} onChange={(e) => patch({ guestNationality: e.target.value })} />
          </div>
          <TextField id="guestAddress" label="Domicilio real" value={draft.guestAddress} onChange={(e) => patch({ guestAddress: e.target.value })} />
          <div className="grid grid-cols-2 gap-3">
            <TextField id="guestCountry" label="País" value={draft.guestCountry} onChange={(e) => patch({ guestCountry: e.target.value })} />
            <TextField id="guestPhone" label="Tel." type="tel" inputMode="tel" value={draft.guestPhone} onChange={(e) => patch({ guestPhone: e.target.value })} />
          </div>
          <TextField
            id="guestEmail"
            label="Mail"
            type="email"
            inputMode="email"
            hint="Se le manda la ficha firmada a este mail."
            value={draft.guestEmail}
            onChange={(e) => patch({ guestEmail: e.target.value })}
          />
          <TextField
            id="emergencyContact"
            label="Contacto de emergencia"
            hint="Opcional — nombre y teléfono."
            value={draft.emergencyContact}
            onChange={(e) => patch({ emergencyContact: e.target.value })}
          />
          <div className="flex flex-col gap-2">
            <p className="text-sm font-medium text-foreground/80">Fotos del documento</p>
            <p className="flex items-center gap-1.5 text-xs text-foreground/50">
              Frente y dorso.
              <HelpTip>Quedan como respaldo interno: no van en la ficha ni en el mail.</HelpTip>
            </p>
            <div className="flex gap-2">
              <label className="flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-foreground/30 text-sm font-medium">
                <CameraIcon /> Sacar foto
                <input type="file" accept="image/*" capture="environment" multiple className="hidden" onChange={(e) => { void addDocument(e.target.files); e.target.value = ""; }} />
              </label>
              <label className="flex h-12 flex-1 cursor-pointer items-center justify-center gap-2 rounded-lg border border-dashed border-foreground/30 text-sm font-medium">
                <GalleryIcon /> Galería
                <input type="file" accept="image/*" multiple className="hidden" onChange={(e) => { void addDocument(e.target.files); e.target.value = ""; }} />
              </label>
            </div>
            {draft.documents.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {draft.documents.map((doc) => (
                  <div key={doc.id} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={doc.preview} alt="Documento" className="aspect-square w-full rounded-lg object-cover" />
                    {doc.status !== "done" && (
                      <span className={`absolute inset-0 flex items-center justify-center rounded-lg text-center text-xs text-white ${doc.status === "error" ? "bg-red-600/80" : "bg-black/40"}`}>
                        {doc.status === "uploading" ? "Subiendo…" : doc.status === "error" ? "No subió" : "Pendiente"}
                      </span>
                    )}
                    <button type="button" onClick={() => removeDocument(doc.id)} aria-label="Quitar foto" className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/60 text-white">
                      <CloseIcon />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {current === "Inventario" && (
        <div className="flex flex-col gap-3">
          <p className="text-sm text-foreground/70">Revisá con el huésped lo que se entrega con la habitación.</p>
          <ul className="flex flex-col gap-2">
            {draft.inventory.map((item, i) => (
              <li key={item.label} className="flex items-center justify-between gap-3 rounded-xl border border-foreground/10 px-4 py-2.5">
                <span className="text-sm">{item.label}</span>
                <div className="flex shrink-0 gap-2">
                  {([true, false] as const).map((ok) => (
                    <button
                      key={String(ok)}
                      type="button"
                      onClick={() => patch({ inventory: draft.inventory.map((x, j) => (j === i ? { ...x, ok } : x)) })}
                      aria-pressed={item.ok === ok}
                      className={`h-11 min-w-16 rounded-lg border px-3 text-sm font-medium ${
                        item.ok === ok
                          ? ok
                            ? "border-emerald-600 bg-emerald-600 text-white"
                            : "border-red-600 bg-red-600 text-white"
                          : "border-foreground/15"
                      }`}
                    >
                      {ok ? "OK" : "Falta"}
                    </button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
          {draft.inventory.length === 0 && (
            <p className="text-sm text-foreground/50">Esta habitación no tiene inventario cargado. Se configura en la edición de la habitación.</p>
          )}
          <TextareaField
            id="inventoryNotes"
            label="Notas u otros"
            hint="Opcional — algo más que se entrega o el estado de algo."
            value={draft.inventoryNotes}
            onChange={(e) => patch({ inventoryNotes: e.target.value })}
            rows={3}
          />
        </div>
      )}

      {current === "Pago" && (
        <div className="flex flex-col gap-4">
          <section className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4">
            <Row label="Llegada" value={`${props.startLabel} ${props.checkInTime}`} />
            <Row label="Salida" value={`${props.endLabel} ${props.checkOutTime}`} />
            <Row label="Noches" value={String(props.nights)} />
            {props.total > 0 ? (
              <>
                <Row label="Total a pagar" value={formatMoney(props.total, props.currency)} />
                <Row label="Paga" value={formatMoney(props.paid, props.currency)} />
                <Row label="Saldo" value={formatMoney(balance, props.currency)} tone={balance > 0 ? "warn" : undefined} />
              </>
            ) : (
              <Row label="Total" value="Sin cargar" />
            )}
          </section>
          <p className="flex items-center gap-1.5 text-xs text-foreground/50">
            El total y los cobros salen de la estadía.
            <HelpTip>Si cobrás algo ahora, registralo en «Cobros» de la estadía antes de hacer el ingreso.</HelpTip>
          </p>

          <section className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
            <h3 className="text-sm font-semibold">Tarjeta en garantía</h3>
            <p className="text-xs text-foreground/50">Solo marca y últimos 4 dígitos. Nunca se guarda el número completo, el vencimiento ni el código de seguridad.</p>
            <div className="grid grid-cols-2 gap-3">
              <SelectField id="cardBrand" label="Marca" value={draft.cardBrand} onChange={(e) => patch({ cardBrand: e.target.value })}>
                <option value="">—</option>
                {CARD_BRANDS.map((b) => (
                  <option key={b} value={b}>{b}</option>
                ))}
              </SelectField>
              <TextField
                id="cardLast4"
                label="Últimos 4"
                inputMode="numeric"
                maxLength={4}
                autoComplete="off"
                value={draft.cardDigits}
                onChange={(e) => patch({ cardDigits: e.target.value.replace(/\D/g, "").slice(0, 4) })}
              />
            </div>
          </section>

          <section className="flex flex-col gap-3 rounded-xl border border-foreground/10 p-4">
            <label className="flex cursor-pointer items-center gap-3 text-sm font-semibold">
              <input type="checkbox" className="size-5" checked={takeGuarantee} onChange={(e) => setTakeGuarantee(e.target.checked)} />
              Deja garantía (efectivo, transferencia…)
            </label>
            {takeGuarantee && (
              <>
                <p className="text-xs text-foreground/50">Queda en Caja → Garantías, para devolverla o cobrarla al irse.</p>
                <PaymentMethodPicker
                  id="guarantee_method"
                  label="Medio de pago"
                  options={props.paymentMethods}
                  value={methodId}
                  onChange={setMethodId}
                  placeholder="Buscar medio de pago…"
                />
                <PaymentAmountFields idPrefix="guarantee" value={amount} onChange={setAmount} adjustmentPercent={method?.adjustmentPercent} />
                {method?.requiresNote && (
                  <TextField id="guarantee_note" label="¿A dónde fue?" value={methodNote} onChange={(e) => setMethodNote(e.target.value)} />
                )}
                {method && isPaymentAmountReady(amount) && !guaranteePayment ? (
                  <p className="text-xs text-amber-700">Falta completar un dato de la garantía.</p>
                ) : null}
              </>
            )}
          </section>
        </div>
      )}

      {current === "Firma" && (
        <div className="flex flex-col gap-3">
          <LanguageToggle value={draft.language} onChange={(language) => patch({ language })} />
          <section className="divide-y divide-foreground/10 rounded-xl border border-foreground/10 px-4">
            <Row label={t.guestName} value={draft.guestName} />
            <Row label={t.arrival} value={`${props.startLabel} ${props.checkInTime}`} />
            <Row label={t.departure} value={`${props.endLabel} ${props.checkOutTime}`} />
            {props.total > 0 && <Row label={t.balance} value={formatMoney(balance, props.currency)} />}
            {guaranteePayment && (
              <Row
                label={t.guarantee}
                value={formatMoney(guaranteePayment.usdAmount ?? guaranteePayment.adjustedAmount, guaranteePayment.usdAmount != null ? "usd" : "ars")}
              />
            )}
            <Row
              label={t.inventoryTitle}
              value={(() => {
                const missing = draft.inventory.filter((i) => i.ok === false).length;
                return missing === 0 ? t.inventoryOk : `${missing} ${t.inventoryMissing.toLowerCase()}`;
              })()}
            />
          </section>
          <section className="flex flex-col gap-2">
            <h3 className="text-sm font-semibold text-foreground/80">{contract.title}</h3>
            <div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border border-foreground/10 px-4 py-3 text-xs leading-relaxed text-foreground/70">
              {contract.paragraphs.map((p, i) => (
                <p key={i} className="whitespace-pre-line">{p}</p>
              ))}
            </div>
          </section>
          <label className="flex cursor-pointer items-start gap-3 rounded-xl border border-foreground/15 px-4 py-3 text-sm">
            <input type="checkbox" checked={draft.accepted} onChange={(e) => patch({ accepted: e.target.checked })} className="mt-0.5 size-5 shrink-0" />
            <span className="text-foreground/80">{t.acceptConditions}</span>
          </label>
          <div className={`flex flex-col gap-3 ${draft.accepted ? "" : "pointer-events-none opacity-50"}`} aria-disabled={!draft.accepted}>
            <p className="text-sm font-medium text-foreground/80">{t.signatureTitle}</p>
            <SignatureCanvas ref={sigRef} />
            <button type="button" className="self-start text-sm text-foreground/60 underline" onClick={() => sigRef.current?.clear()}>
              {draft.language === "en" ? "Clear" : "Borrar firma"}
            </button>
            <TextField id="signerName" label={t.signerName} value={draft.signerName} onChange={(e) => patch({ signerName: e.target.value })} />
          </div>
          {docsPending && <p className="text-xs text-amber-700">Las fotos del documento todavía se están subiendo…</p>}
        </div>
      )}

      <FormError>{error}</FormError>

      <div className="flex gap-3 pt-2">
        {step > 0 && (
          <Button type="button" variant="secondary" onClick={back} className="flex-1" disabled={saving}>
            Atrás
          </Button>
        )}
        {step < CHECK_IN_STEPS.length - 1 ? (
          <Button type="button" onClick={next} className="flex-1">
            Siguiente
          </Button>
        ) : (
          <Button type="button" onClick={confirm} disabled={saving} className="flex-1">
            {saving ? "Guardando…" : "Confirmar ingreso"}
          </Button>
        )}
      </div>
    </div>
  );
}

function LanguageToggle({ value, onChange }: { value: Locale; onChange: (l: Locale) => void }) {
  return (
    <div className="flex items-center justify-between gap-3">
      <span className="text-sm text-foreground/70">Idioma de la ficha</span>
      <div className="flex overflow-hidden rounded-lg border border-foreground/15">
        {(["es", "en"] as const).map((l) => (
          <button
            key={l}
            type="button"
            onClick={() => onChange(l)}
            aria-pressed={value === l}
            className={`h-10 px-4 text-sm font-medium ${value === l ? "bg-foreground text-background" : ""}`}
          >
            {l === "es" ? "Español" : "English"}
          </button>
        ))}
      </div>
    </div>
  );
}
