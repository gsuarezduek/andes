import "server-only";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import { prisma } from "@/lib/prisma";
import { storage, roomCheckInPdfKey } from "@/lib/storage";
import { COMPANY, formatMoney } from "@/lib/contract";
import { formatDateTime } from "@/lib/datetime";
import { contractTextsFromVersion, type ResolvedContract } from "@/lib/contract-text";
import { resolveEmailConfig } from "@/lib/email/settings";
import { sendActaEmailTo, type EmailAttempt } from "@/lib/acta";
import { roomCheckInDictionary } from "@/lib/i18n/room-checkin";
import type { Locale } from "@/lib/i18n";
import type { ActaRow } from "@/lib/acta/types";
import { dateToKey, nightsBetween } from "./dates";
import { defaultRoomContractTexts, partiesText } from "./check-in";
import { RoomCheckInDocument } from "./check-in-pdf";

const VERSION_SELECT = { id: true, esTitle: true, esBody: true, enTitle: true, enBody: true } as const;

/** Condiciones de habitaciones vigentes: la versión más nueva, o el texto original. */
export async function getCurrentRoomContract(): Promise<ResolvedContract> {
  const v = await prisma.roomContractVersion.findFirst({ orderBy: { createdAt: "desc" }, select: VERSION_SELECT });
  return v ? { versionId: v.id, texts: contractTextsFromVersion(v) } : { versionId: null, texts: defaultRoomContractTexts() };
}

/** Condiciones de una versión puntual (la que firmó una ficha). Null → texto original. */
export async function getRoomContractByVersion(versionId: string | null | undefined): Promise<ResolvedContract> {
  if (!versionId) return { versionId: null, texts: defaultRoomContractTexts() };
  const v = await prisma.roomContractVersion.findUnique({ where: { id: versionId }, select: VERSION_SELECT });
  return v ? { versionId: v.id, texts: contractTextsFromVersion(v) } : { versionId: null, texts: defaultRoomContractTexts() };
}

/** "YYYY-MM-DD" → "DD/MM/YYYY" sin pasar por zona horaria (fecha pura). */
const keyToDisplay = (k: string) => `${k.slice(8, 10)}/${k.slice(5, 7)}/${k.slice(0, 4)}`;

/** Arma y renderiza el PDF de la ficha. Solo usa la copia guardada en la ficha: regenerable sin cambios. */
export async function renderRoomCheckInPdf(checkInId: string): Promise<Buffer> {
  const c = await prisma.roomCheckIn.findUnique({ where: { id: checkInId } });
  if (!c) throw new Error(`room check-in ${checkInId} not found`);

  const locale = c.language as Locale;
  const t = roomCheckInDictionary(locale);
  const contract = (await getRoomContractByVersion(c.contractVersionId)).texts[locale];

  let signatureDataUri: string | undefined;
  try {
    const { body, contentType } = await storage().get(c.signatureKey);
    signatureDataUri = `data:${contentType};base64,${body.toString("base64")}`;
  } catch (e) {
    console.error(`[room-check-in] no se pudo leer la firma (${checkInId}, key "${c.signatureKey}")`, e);
  }

  const guestRows: ActaRow[] = [
    { label: t.guestName, value: c.guestName },
    { label: t.doc, value: c.guestDocNumber },
  ];
  const opt = (label: string, value: string | null) => {
    if (value) guestRows.push({ label, value });
  };
  opt(t.nationality, c.guestNationality);
  opt(t.address, c.guestAddress);
  opt(t.country, c.guestCountry);
  opt(t.phone, c.guestPhone);
  opt(t.email, c.guestEmail);
  opt(t.emergencyContact, c.emergencyContact);

  const startKey = dateToKey(c.startDate);
  const endKey = dateToKey(c.endDate);
  const stayRows: ActaRow[] = [
    { label: t.arrival, value: `${keyToDisplay(startKey)} ${c.checkInTime}` },
    { label: t.departure, value: `${keyToDisplay(endKey)} ${c.checkOutTime}` },
    { label: t.nights, value: String(nightsBetween(startKey, endKey)) },
  ];
  if (c.cardBrand || c.cardLast4) {
    stayRows.push({
      label: t.card,
      value: [c.cardBrand, c.cardLast4 ? `${t.cardEnding} ${c.cardLast4}` : null].filter(Boolean).join(" "),
    });
  }

  const total = Number(c.totalAmount);
  const paid = Number(c.paidAmount);
  const moneyRows: ActaRow[] = [];
  if (total > 0) {
    moneyRows.push({ label: t.total, value: formatMoney(total, c.currency) });
    moneyRows.push({ label: t.paid, value: formatMoney(paid, c.currency) });
    moneyRows.push({ label: t.balance, value: formatMoney(Math.max(0, total - paid), c.currency) });
  } else if (paid > 0) {
    moneyRows.push({ label: t.paid, value: formatMoney(paid, c.currency) });
  }
  if (c.guaranteeAmount != null && c.guaranteeCurrency) {
    moneyRows.push({
      label: t.guarantee,
      value: `${formatMoney(Number(c.guaranteeAmount), c.guaranteeCurrency)}${c.guaranteeMethodName ? ` (${c.guaranteeMethodName})` : ""}`,
    });
  }

  const inventory = Array.isArray(c.inventory)
    ? (c.inventory as { label?: unknown; ok?: unknown }[])
        .filter((i) => typeof i?.label === "string")
        .map((i) => ({ label: i.label as string, ok: i.ok === true }))
    : [];

  const element = createElement(RoomCheckInDocument, {
    t,
    company: COMPANY,
    parties: partiesText(t.parties, COMPANY),
    placeStr: c.roomAddress ? `${c.roomName} — ${c.roomAddress}` : c.roomName,
    dateStr: formatDateTime(c.createdAt, locale),
    guestRows,
    stayRows,
    moneyRows,
    inventory,
    inventoryNotes: c.inventoryNotes,
    contract,
    signatureDataUri,
    signerName: c.signerName,
    registeredBy: c.userName,
  }) as unknown as ReactElement<DocumentProps>;
  return renderToBuffer(element);
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Genera el PDF, lo guarda y lo manda por email al huésped y al admin (por
 * separado, como el acta: un mail inválido del huésped no frena la copia del
 * admin). Corre después de confirmar (`after()`), nunca bloquea el ingreso.
 * Reintentable desde la ficha de la estadía.
 */
export async function generateAndSendRoomCheckIn(checkInId: string): Promise<void> {
  const pdf = await renderRoomCheckInPdf(checkInId);
  await storage().put(roomCheckInPdfKey(checkInId), pdf, "application/pdf");
  const c = await prisma.roomCheckIn.update({
    where: { id: checkInId },
    data: { pdfGeneratedAt: new Date() },
  });

  const locale = c.language as Locale;
  const t = roomCheckInDictionary(locale);
  const { from: fromOverride, content } = await resolveEmailConfig(locale);
  const apiKey = process.env.RESEND_API_KEY;
  const from = fromOverride ?? process.env.EMAIL_FROM;

  if (!apiKey || !from) {
    console.warn("[room-check-in] Resend no configurado — PDF guardado, email omitido");
    const error = "Resend no está configurado (falta API key o remitente).";
    await prisma.roomCheckIn.update({
      where: { id: checkInId },
      data: { clientEmailStatus: "skipped", clientEmailError: error, adminEmailStatus: "skipped", adminEmailError: error },
    });
    return;
  }

  const filename = `ficha-ingreso-${checkInId}.pdf`;
  const html = `<p>${content.greeting} ${c.guestName},</p><p>${t.emailBody}</p><p>${content.attachmentNote}</p><p>${content.regards.replace(/\n/g, "<br>")}</p>`;
  const { Resend } = await import("resend");
  const resend = new Resend(apiKey);
  const mail = { from, subject: t.emailSubject, html, pdf, filename };

  let clientResult: EmailAttempt;
  if (!c.guestEmail) clientResult = { status: "skipped", error: "No se cargó el mail del huésped." };
  else if (!EMAIL_RE.test(c.guestEmail)) clientResult = { status: "failed", error: `El mail cargado ("${c.guestEmail}") no tiene un formato válido.` };
  else clientResult = await sendActaEmailTo(resend, { ...mail, to: c.guestEmail });

  const admin = process.env.ADMIN_EMAIL;
  const adminResult: EmailAttempt = admin
    ? await sendActaEmailTo(resend, { ...mail, to: admin })
    : { status: "skipped", error: "ADMIN_EMAIL no está configurado." };

  await prisma.roomCheckIn.update({
    where: { id: checkInId },
    data: {
      clientEmailStatus: clientResult.status,
      clientEmailError: clientResult.error ?? null,
      clientEmailSentAt: clientResult.sentAt ?? null,
      adminEmailStatus: adminResult.status,
      adminEmailError: adminResult.error ?? null,
      adminEmailSentAt: adminResult.sentAt ?? null,
    },
  });
  if (clientResult.status === "failed") console.error(`[room-check-in] envío al huésped falló (${checkInId}): ${clientResult.error}`);
  if (adminResult.status === "failed") console.error(`[room-check-in] envío al admin falló (${checkInId}): ${adminResult.error}`);
}
