import { formatDateTime } from "@/lib/datetime";
import { isPdfReceipt, receiptUrl, type BookingReceipt } from "@/lib/booking-receipts";

/**
 * Comprobantes de pago que el cliente subió en la página de la orden de la
 * web (v177). Se confirman en VikRentCar; acá se ven para no tener que ir a
 * buscarlos al WhatsApp.
 */
export function BookingReceiptsSection({
  rentalId,
  receipts,
  confirmed,
  wpOrderUrl,
}: {
  rentalId: string;
  receipts: BookingReceipt[];
  confirmed: boolean;
  wpOrderUrl: string | null;
}) {
  if (receipts.length === 0) return null;
  const conflict = receipts.some((r) => !r.locked);
  return (
    <section
      className={`rounded-lg border px-4 py-3 text-sm ${
        conflict ? "border-red-500/30 bg-red-500/5" : "border-emerald-500/30 bg-emerald-500/5"
      }`}
    >
      <p className="font-semibold">
        📎 {receipts.length === 1 ? "Comprobante de pago subido en la web" : `${receipts.length} comprobantes de pago subidos en la web`}
      </p>
      {!confirmed ? (
        <p className="mt-1 text-foreground/70">
          Revisalo y confirmá o cancelá la orden en VikRentCar. Mientras tanto, el auto queda bloqueado en la web.
          {wpOrderUrl ? (
            <>
              {" "}
              <a href={wpOrderUrl} target="_blank" rel="noopener noreferrer" className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">
                Abrir la orden
              </a>
            </>
          ) : null}
        </p>
      ) : null}
      {conflict ? (
        <p className="mt-1 font-medium text-red-700 dark:text-red-400">
          Cuando el cliente subió un comprobante, el auto ya no estaba libre en la web y no se bloqueó: hay que resolverlo con el cliente.
        </p>
      ) : null}
      <ul className="mt-3 flex flex-wrap gap-3">
        {receipts.map((r) => {
          const href = receiptUrl(rentalId, r.id);
          return (
            <li key={r.id} className="w-36">
              <a
                href={href}
                target="_blank"
                rel="noopener noreferrer"
                className="block overflow-hidden rounded-md border border-foreground/15 bg-background hover:ring-2 hover:ring-indigo-300"
              >
                {isPdfReceipt(r) ? (
                  <span className="flex h-24 items-center justify-center text-xs font-semibold text-foreground/60">📄 Ver PDF</span>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element -- viene de una ruta autenticada, sin optimizar
                  <img src={href} alt="Comprobante de pago" className="h-24 w-full object-cover" loading="lazy" />
                )}
              </a>
              <p className="mt-1 text-xs text-foreground/60">
                {formatDateTime(new Date(r.uploadedAt))}
                {r.locked ? "" : " · no bloqueó"}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
