import { describe, it, expect } from "vitest";
import { pickReturnConflicts } from "@/lib/rental-return-conflicts-plan";

const d = (iso: string) => new Date(iso);
const NOW = d("2026-12-25T16:15:26Z");
const late = [{ id: "shely", clientName: "Shely", endAt: d("2026-12-25T16:15:00Z"), vehicleId: "jeep" }];
const upcoming = (startAt: string, vehicleId = "jeep") => ({
  id: `r-${startAt}`,
  clientName: "Cliente",
  startAt: d(startAt),
  endAt: d("2026-12-30T10:00:00Z"),
  vehicleId,
});

describe("pickReturnConflicts (v288)", () => {
  it("avisa la reserva que retira en las próximas 24 h el auto que no volvió", () => {
    const res = pickReturnConflicts([upcoming("2026-12-26T14:00:00Z")], late, NOW);
    expect(res).toHaveLength(1);
    expect(res[0].late.id).toBe("shely");
  });

  it("también la que ya debería haber retirado", () => {
    expect(pickReturnConflicts([upcoming("2026-12-25T15:00:00Z")], late, NOW)).toHaveLength(1);
  });

  it("no avisa una reserva de más adelante ni la de otro auto", () => {
    expect(pickReturnConflicts([upcoming("2026-12-26T16:16:00Z"), upcoming("2026-12-26T10:00:00Z", "otro")], late, NOW)).toEqual([]);
  });

  it("sin devolución vencida no hay aviso", () => {
    const onTime = [{ ...late[0], endAt: d("2026-12-25T18:00:00Z") }];
    expect(pickReturnConflicts([upcoming("2026-12-26T14:00:00Z")], onTime, NOW)).toEqual([]);
  });
});
