import { describe, expect, it } from "vitest";
import { mendozaWallTimeToUtc, utcToVikRentCarUnix, vikRentCarUnixToUtc } from "@/lib/datetime";
import {
  bookingLinkStatus,
  isLinkPreviewAgent,
  webBookingDays,
  webBookingUrl,
  webSearchUrl,
} from "@/lib/booking-links/web";

const at = (wall: string) => mendozaWallTimeToUtc(wall);

describe("utcToVikRentCarUnix", () => {
  it("da el mismo timestamp que la web real (15/01/2027 10:00 → 1800007200)", () => {
    expect(utcToVikRentCarUnix(at("2027-01-15T10:00"))).toBe(1800007200);
    expect(utcToVikRentCarUnix(at("2027-01-18T10:00"))).toBe(1800266400);
  });

  it("es la inversa de vikRentCarUnixToUtc", () => {
    const d = at("2026-12-24T18:30");
    expect(vikRentCarUnixToUtc(utcToVikRentCarUnix(d)).getTime()).toBe(d.getTime());
  });
});

describe("webBookingDays", () => {
  it("cuenta días de 24 h y un resto suma un día", () => {
    expect(webBookingDays(at("2027-01-15T10:00"), at("2027-01-18T10:00"))).toBe(3);
    expect(webBookingDays(at("2027-01-15T10:00"), at("2027-01-18T12:00"))).toBe(4);
    expect(webBookingDays(at("2027-01-15T10:00"), at("2027-01-15T18:00"))).toBe(1);
  });

  it("respeta las horas de tolerancia", () => {
    expect(webBookingDays(at("2027-01-15T10:00"), at("2027-01-18T11:00"), 1)).toBe(3);
    expect(webBookingDays(at("2027-01-15T10:00"), at("2027-01-18T12:00"), 1)).toBe(4);
  });
});

describe("webBookingUrl", () => {
  it("arma el link al paso final igual que el que se probó en el sitio", () => {
    const url = new URL(
      webBookingUrl({
        wpCarId: 16,
        startAt: at("2027-01-15T10:00"),
        endAt: at("2027-01-18T10:00"),
        pickupPlaceId: 4,
        returnPlaceId: 4,
        token: "abc123",
      }),
    );
    expect(url.origin + url.pathname).toBe("https://mdzrentacar.com/alquilar-autos-en-mendoza/");
    expect(Object.fromEntries(url.searchParams)).toEqual({
      task: "oconfirm",
      carid: "16",
      days: "3",
      pickup: "1800007200",
      release: "1800266400",
      place: "4",
      returnplace: "4",
      priceid: "1",
      Itemid: "34",
      andes_hold: "abc123",
    });
  });
});

describe("webSearchUrl", () => {
  const range = { startAt: at("2027-01-15T10:00"), endAt: at("2027-01-18T09:30"), pickupPlaceId: 5, returnPlaceId: 4 };

  it("vuelve a la búsqueda con las mismas fechas, como el formulario del sitio", () => {
    const url = new URL(webSearchUrl(range, at("2027-01-10T00:00")));
    expect(Object.fromEntries(url.searchParams)).toEqual({
      task: "search",
      pickupdate: "15/01/2027",
      pickuph: "10",
      pickupm: "0",
      releasedate: "18/01/2027",
      releaseh: "9",
      releasem: "30",
      place: "5",
      returnplace: "4",
    });
  });

  it("con fechas pasadas, la búsqueda vacía", () => {
    expect(webSearchUrl(range, at("2027-01-16T00:00"))).toBe("https://mdzrentacar.com/alquilar-autos-en-mendoza/");
  });
});

describe("bookingLinkStatus", () => {
  const now = at("2027-01-10T12:00");
  it("activo, vencido, reservado o sin link", () => {
    expect(bookingLinkStatus({ bookingToken: null, holdUntil: null, bookedRentalId: null }, now)).toBe("none");
    expect(bookingLinkStatus({ bookingToken: "t", holdUntil: at("2027-01-10T12:30"), bookedRentalId: null }, now)).toBe("active");
    expect(bookingLinkStatus({ bookingToken: "t", holdUntil: at("2027-01-10T11:59"), bookedRentalId: null }, now)).toBe("expired");
    expect(bookingLinkStatus({ bookingToken: "t", holdUntil: at("2027-01-10T12:30"), bookedRentalId: "r" }, now)).toBe("booked");
  });
});

describe("isLinkPreviewAgent", () => {
  it("reconoce la vista previa de WhatsApp y no un navegador", () => {
    expect(isLinkPreviewAgent("WhatsApp/2.23.20.0 A")).toBe(true);
    expect(isLinkPreviewAgent("facebookexternalhit/1.1")).toBe(true);
    expect(isLinkPreviewAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe(false);
    expect(isLinkPreviewAgent(null)).toBe(false);
  });
});
