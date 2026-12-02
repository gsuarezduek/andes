import { describe, it, expect } from "vitest";
import { canMove, moveInOrder } from "../ordering";

const list = [
  { id: "hertz", active: true },
  { id: "europcar", active: true },
  { id: "sixt", active: true },
  { id: "futura", active: false },
  { id: "rentauto", active: false },
];

describe("moveInOrder", () => {
  it("sube intercambiando con el de arriba y renumera 1..n", () => {
    expect(moveInOrder(list, "sixt", "up")).toEqual([
      { id: "hertz", ordering: 1 },
      { id: "sixt", ordering: 2 },
      { id: "europcar", ordering: 3 },
      { id: "futura", ordering: 4 },
      { id: "rentauto", ordering: 5 },
    ]);
  });
  it("no sale de su grupo ni de la lista", () => {
    expect(moveInOrder(list, "hertz", "up")).toBeNull();
    expect(moveInOrder(list, "sixt", "down")).toBeNull(); // abajo hay un inactivo
    expect(moveInOrder(list, "futura", "up")).toBeNull();
    expect(moveInOrder(list, "rentauto", "down")).toBeNull();
    expect(moveInOrder(list, "otro", "up")).toBeNull();
  });
  it("canMove refleja lo mismo", () => {
    expect(canMove(list, 0)).toEqual({ up: false, down: true });
    expect(canMove(list, 2)).toEqual({ up: true, down: false });
    expect(canMove(list, 3)).toEqual({ up: false, down: true });
  });
});
