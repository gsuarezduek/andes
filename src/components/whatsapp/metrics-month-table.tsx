import { percentOrDash, type WhatsAppMonthMetrics } from "@/lib/whatsapp/metrics";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
export const monthLabel = (ym: string) => `${MONTHS[Number(ym.slice(5)) - 1]} ${ym.slice(2, 4)}`;

/** Chats, consultas y conversión mes a mes. "Sin datos" = mes anterior a las consultas etiquetadas (ver `TrackedSinceNote`). */
export function WhatsAppMonthTable({ data }: { data: WhatsAppMonthMetrics[] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[26rem] text-sm tabular-nums">
        <thead className="text-foreground/60">
          <tr className="border-b border-foreground/10 text-right">
            <th className="py-2 text-left font-medium">Mes</th>
            <th className="py-2 font-medium">Chats</th>
            <th className="py-2 font-medium">Consultas</th>
            <th className="py-2 font-medium">Reservas</th>
            <th className="py-2 font-medium">Conversión</th>
          </tr>
        </thead>
        <tbody>
          {data.map((m) => (
            <tr key={m.month} className="border-b border-foreground/5 text-right last:border-0">
              <td className="py-2 text-left font-medium">{monthLabel(m.month)}</td>
              <td className="py-2">{m.chats === 0 ? <span className="text-foreground/50">sin mensajes</span> : m.chats}</td>
              {m.inquiries === null ? (
                <td colSpan={3} className="py-2 text-foreground/50">
                  sin datos
                </td>
              ) : (
                <>
                  <td className="py-2">{m.inquiries}</td>
                  <td className="py-2">{m.won}</td>
                  <td className="py-2">{percentOrDash(m.wonPercent)}</td>
                </>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
