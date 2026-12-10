import "server-only";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { renderToBuffer, type DocumentProps } from "@react-pdf/renderer";
import { createElement, type ReactElement } from "react";
import { prisma } from "@/lib/prisma";
import { BookingConfirmationDocument } from "./pdf";
import { CONFIRMATION_RENTAL_SELECT, buildConfirmationData, confirmationFileName } from "./data";
import type { ConfirmationLocale } from "./dictionary";

let logoCache: string | null = null;

/** Logo de MDZ (public/brand) como data URI para react-pdf. */
async function logoDataUri(): Promise<string> {
  if (!logoCache) {
    const buf = await readFile(path.join(process.cwd(), "public", "brand", "mdz-logo-bw.png"));
    logoCache = `data:image/png;base64,${buf.toString("base64")}`;
  }
  return logoCache;
}

/**
 * Arma la confirmación de reserva a demanda. Solo lee: no guarda el PDF ni
 * toca la reserva. `null` si la reserva no existe o es un bloqueo de service.
 */
export async function renderBookingConfirmation(
  rentalId: string,
  locale: ConfirmationLocale,
): Promise<{ pdf: Buffer; fileName: string; number: string } | null> {
  const rental = await prisma.rental.findUnique({ where: { id: rentalId }, select: CONFIRMATION_RENTAL_SELECT });
  if (!rental || rental.status === "out_of_service") return null;

  const data = buildConfirmationData(rental, locale);
  const element = createElement(BookingConfirmationDocument, {
    data,
    logoDataUri: await logoDataUri(),
  }) as unknown as ReactElement<DocumentProps>;
  const pdf = await renderToBuffer(element);
  return { pdf, fileName: confirmationFileName(data.number, locale), number: data.number };
}
