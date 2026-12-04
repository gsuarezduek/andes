import { it, expect } from "vitest";
import { matchPlaceId } from "@/lib/location-fees";

const places = [
  { id: 4, name: "Oficina Mendoza Ciudad" },
  { id: 5, name: "Aeropuerto Mendoza Auto" },
];

it("encuentra el lugar que nombró el cliente, o ninguno", () => {
  expect(matchPlaceId(places, "aeropuerto")).toBe(5);
  expect(matchPlaceId(places, "Oficina")).toBe(4);
  expect(matchPlaceId(places, "terminal")).toBeNull();
  expect(matchPlaceId(places, "el")).toBeNull();
  expect(matchPlaceId(places, null)).toBeNull();
});
