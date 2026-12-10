import "server-only";
import { env } from "@/lib/env";

const ALLOWED = new Set(["image/jpeg", "image/png", "image/webp", "application/pdf"]);

/**
 * Pide el archivo de un comprobante a andes-sync (`/receipts/{id}`, solo
 * lectura, con el mismo token del sync). Devuelve null si WordPress no lo
 * tiene o responde algo que no es un comprobante.
 */
export async function fetchReceiptFile(receiptId: number): Promise<{ body: ArrayBuffer; mime: string } | null> {
  const { url, token } = env.wpRest;
  const res = await fetch(`${url.replace(/\/$/, "")}/receipts/${receiptId}`, {
    headers: { "X-Andes-Token": token },
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) return null;
  const mime = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!ALLOWED.has(mime)) return null;
  return { body: await res.arrayBuffer(), mime };
}
