import { describe, expect, it } from "vitest";
import { mendozaWallTimeToUtc } from "@/lib/datetime";
import { matchBookingLink } from "@/lib/booking-links/attach";

const at = (wall: string) => mendozaWallTimeToUtc(wall);
const link = (id: string, createdAt: string, wpCarId = 16) => ({
  id,
  wpCarId,
  startAt: at("2027-01-15T10:00"),
  endAt: at("2027-01-18T10:00"),
  createdAt: at(createdAt),
});
const order = { idcar: 16, startAt: at("2027-01-15T10:00"), endAt: at("2027-01-18T10:00"), createdAt: at("2027-01-05T12:10") };

describe("matchBookingLink", () => {
  it("vincula el link más reciente del mismo modelo y fechas, anterior a la orden", () => {
    const picked = matchBookingLink(order, [link("viejo", "2027-01-04T09:00"), link("nuevo", "2027-01-05T12:00")]);
    expect(picked?.id).toBe("nuevo");
  });

  it("no vincula si cambia el modelo, la hora o si el link es posterior a la orden", () => {
    expect(matchBookingLink(order, [link("otro", "2027-01-05T12:00", 17)])).toBeNull();
    expect(matchBookingLink({ ...order, endAt: at("2027-01-18T11:00") }, [link("a", "2027-01-05T12:00")])).toBeNull();
    expect(matchBookingLink(order, [link("tarde", "2027-01-05T13:00")])).toBeNull();
  });

  it("tolera unos minutos de diferencia entre relojes", () => {
    expect(matchBookingLink(order, [link("casi", "2027-01-05T12:13")])?.id).toBe("casi");
  });
});
