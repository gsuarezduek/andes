"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { Badge } from "@/components/ui/badge";
import { Button, ButtonLink } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { DateField, FormError, TextField } from "@/components/ui/fields";
import { LostInquiryModal } from "@/components/whatsapp/lost-inquiry-modal";
import { LOST_REASONS } from "@/lib/whatsapp/categories";
import { formatArs } from "@/lib/contract";
import { formatDate } from "@/lib/datetime";
import type { InquiryData } from "@/lib/whatsapp/classification-parse";
import type { InquiryFleet } from "@/lib/whatsapp/inquiry-fleet";
import { reopenLostInquiry, updateInquiry } from "@/app/(app)/whatsapp/actions";
import type { WhatsAppLostReason } from "@prisma/client";

const MAX_OPTIONS = 6;

/** "2026-12-10" → "10/12". */
const shortKey = (key: string) => key.slice(5).split("-").reverse().join("/");

export type InquiryView = {
  id: string;
  data: InquiryData;
  wonAt: Date | null;
  rentalId: string | null;
  lostAt: Date | null;
  lostReason: WhatsAppLostReason | null;
  lostNote: string | null;
  lostByName: string | null;
};

/** Qué quiere alquilar el cliente (lo saca la IA de la charla), qué hay libre y los atajos para cotizar o reservar. */
export function InquiryPanel({
  conversationId,
  inquiry,
  fleet,
}: {
  conversationId: string;
  inquiry: InquiryView;
  /** Solo con la consulta abierta. */
  fleet: InquiryFleet | null;
}) {
  const [editing, setEditing] = useState(false);
  const [losing, setLosing] = useState(false);
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const d = inquiry.data;
  const open = !inquiry.wonAt && !inquiry.lostAt;

  const moment = (key: string | null, time: string | null) =>
    key ? `${shortKey(key)}${time ? `, ${time}` : ""}` : time;
  const rows: [string, string | null][] = [
    ["Retiro", [moment(d.startDate, d.pickupTime), d.pickupPlace].filter(Boolean).join(" · ") || null],
    ["Devolución", [moment(d.endDate, d.returnTime), d.returnPlace].filter(Boolean).join(" · ") || null],
    ["Personas", d.passengers ? String(d.passengers) : null],
    ["Auto", d.carCategory],
    ["Extras", d.extras.join(", ") || null],
  ];

  const quoteHref = (vehicleId: string) =>
    `/calendar?${new URLSearchParams({ from: d.startDate!, to: d.endDate!, quote: vehicleId, chat: conversationId })}`;
  const rentalHref = (vehicleId?: string) =>
    `/rentals/new?${new URLSearchParams({ chat: conversationId, ...(vehicleId ? { vehicle: vehicleId } : {}) })}`;

  return (
    <div className="flex flex-col gap-3 text-sm">
      {inquiry.wonAt ? (
        <p className="flex flex-wrap items-center gap-2">
          <Badge tone="emerald">Terminó en reserva</Badge>
          {inquiry.rentalId ? (
            <Link href={`/rentals/${inquiry.rentalId}`} className="font-medium underline underline-offset-2">
              Ver reserva
            </Link>
          ) : null}
        </p>
      ) : null}
      {inquiry.lostAt ? (
        <div className="flex flex-col gap-1">
          <p className="flex flex-wrap items-center gap-2">
            <Badge tone="red">Perdida</Badge>
            {LOST_REASONS.find((r) => r.value === inquiry.lostReason)?.label}
          </p>
          {inquiry.lostNote ? <p className="break-words">{inquiry.lostNote}</p> : null}
          <p className="text-xs text-foreground/50">
            {inquiry.lostByName}, {formatDate(inquiry.lostAt)}
          </p>
        </div>
      ) : null}

      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-foreground/50">{label}</dt>
            <dd className={`break-words text-right ${value ? "" : "text-foreground/40"}`}>{value ?? "Sin dato"}</dd>
          </div>
        ))}
      </dl>

      {open && fleet ? (
        <div className="flex flex-col gap-2 border-t border-foreground/10 pt-3">
          <p className="font-medium">Autos libres</p>
          {!fleet.ok ? <p className="text-foreground/60">{fleet.error}</p> : null}
          {fleet.ok && fleet.options.length === 0 ? (
            <p className="font-medium text-red-600 dark:text-red-400">No hay ningún auto libre en esas fechas.</p>
          ) : null}
          {fleet.ok ? (
            <>
              <ul className="flex flex-col divide-y divide-foreground/10">
                {fleet.options.slice(0, MAX_OPTIONS).map((o) => (
                  <li key={o.label} className="flex items-center justify-between gap-2 py-2">
                    <div className="min-w-0">
                      <p className={o.requested ? "font-semibold" : ""}>
                        {o.label}
                        {o.units > 1 ? <span className="text-foreground/50"> ×{o.units}</span> : null}
                      </p>
                      <p className="text-xs text-foreground/60">
                        {o.total != null ? `${formatArs(o.total)} por ${o.days} día${o.days === 1 ? "" : "s"}` : "Sin precio confirmado"}
                      </p>
                    </div>
                    <div className="flex shrink-0 gap-3 text-xs font-medium">
                      <Link href={quoteHref(o.vehicleId)} className="py-2 underline underline-offset-2">
                        Cotizar
                      </Link>
                      <Link href={rentalHref(o.vehicleId)} className="py-2 underline underline-offset-2">
                        Reservar
                      </Link>
                    </div>
                  </li>
                ))}
              </ul>
              {fleet.options.length > MAX_OPTIONS ? (
                <Link href={`/calendar?from=${d.startDate}`} className="text-xs underline underline-offset-2">
                  Ver los otros {fleet.options.length - MAX_OPTIONS} modelos en el Calendario
                </Link>
              ) : null}
            </>
          ) : null}
        </div>
      ) : null}

      <FormError>{error}</FormError>
      {open ? (
        <>
          {!fleet?.ok ? (
            <ButtonLink href={rentalHref()} variant="secondary" className="h-9 text-sm">
              Crear reserva
            </ButtonLink>
          ) : null}
          <div className="flex items-center justify-between">
            <button type="button" onClick={() => setEditing(true)} className="font-medium underline underline-offset-2">
              Corregir datos
            </button>
            <button type="button" onClick={() => setLosing(true)} className="text-foreground/60 hover:text-red-600">
              Marcar perdida
            </button>
          </div>
        </>
      ) : inquiry.lostAt ? (
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              setError((await reopenLostInquiry(inquiry.id)).error);
            })
          }
          className="self-start font-medium underline underline-offset-2"
        >
          Volver a abrir
        </button>
      ) : null}

      {editing ? <EditInquiryModal inquiry={inquiry} onClose={() => setEditing(false)} /> : null}
      <LostInquiryModal
        open={losing}
        conversationIds={[conversationId]}
        onClose={() => setLosing(false)}
        onDone={() => setLosing(false)}
      />
    </div>
  );
}

function EditInquiryModal({ inquiry, onClose }: { inquiry: InquiryView; onClose: () => void }) {
  const [v, setV] = useState(() => ({
    ...inquiry.data,
    startDate: inquiry.data.startDate ?? "",
    endDate: inquiry.data.endDate ?? "",
    passengers: inquiry.data.passengers ? String(inquiry.data.passengers) : "",
    extras: inquiry.data.extras.join(", "),
  }));
  const [error, setError] = useState<string>();
  const [pending, start] = useTransition();
  const text = (key: "pickupTime" | "returnTime" | "pickupPlace" | "returnPlace" | "carCategory" | "passengers" | "extras") => ({
    id: key,
    value: v[key] ?? "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setV((prev) => ({ ...prev, [key]: e.target.value })),
  });

  function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(undefined);
    start(async () => {
      const result = await updateInquiry(inquiry.id, {
        ...v,
        startDate: v.startDate || null,
        endDate: v.endDate || null,
        passengers: Number(v.passengers) || null,
        extras: v.extras.split(","),
      });
      if (result.error) setError(result.error);
      else onClose();
    });
  }

  return (
    <Modal open onClose={onClose} title="Datos de la consulta" className="max-w-md">
      <form onSubmit={submit} className="flex flex-col gap-3">
        <div className="grid grid-cols-2 gap-3">
          <DateField id="startDate" label="Retiro" value={v.startDate} onChange={(startDate) => setV((p) => ({ ...p, startDate }))} />
          <TextField label="Hora" type="time" {...text("pickupTime")} />
          <DateField id="endDate" label="Devolución" value={v.endDate} onChange={(endDate) => setV((p) => ({ ...p, endDate }))} />
          <TextField label="Hora" type="time" {...text("returnTime")} />
          <TextField label="Lugar de retiro" {...text("pickupPlace")} />
          <TextField label="Lugar de devolución" {...text("returnPlace")} />
          <TextField label="Personas" type="number" inputMode="numeric" min={1} max={20} {...text("passengers")} />
          <TextField label="Auto" {...text("carCategory")} />
        </div>
        <TextField label="Extras" hint="Separados por comas" {...text("extras")} />
        <p className="text-xs text-foreground/60">Lo que corrijas acá no lo cambia la IA.</p>
        <FormError>{error}</FormError>
        <div className="flex gap-2">
          <Button type="button" variant="secondary" className="flex-1" onClick={onClose} disabled={pending}>
            Cancelar
          </Button>
          <Button type="submit" className="flex-1" disabled={pending}>
            {pending ? "Guardando…" : "Guardar"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
