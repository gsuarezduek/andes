import { describe, it, expect } from "vitest";
import { groupUsersByRole } from "@/lib/user-groups";

const u = (name: string, role: "empleado" | "admin" | "finanzas" | "observador", extra: { owner?: boolean; active?: boolean } = {}) => ({
  name,
  role,
  owner: extra.owner ?? false,
  active: extra.active ?? true,
});

describe("groupUsersByRole", () => {
  it("ordena empleados, admins, finanzas, socios y propietario; sin grupos vacíos", () => {
    const { groups } = groupUsersByRole([
      u("Zoe", "admin"),
      u("Dueño", "admin", { owner: true }),
      u("Socio", "observador"),
      u("Beto", "empleado"),
      u("Ana", "empleado"),
    ]);
    expect(groups.map((g) => g.label)).toEqual(["Empleados", "Administradores", "Socios", "Propietario"]);
    expect(groups[0].users.map((x) => x.name)).toEqual(["Ana", "Beto"]);
    expect(groups[3].users.map((x) => x.name)).toEqual(["Dueño"]);
  });

  it("los inactivos salen de los grupos y quedan como archivados", () => {
    const { groups, archived } = groupUsersByRole([
      u("Carla", "empleado", { active: false }),
      u("Beto", "empleado"),
      u("Ana", "admin", { active: false }),
    ]);
    expect(groups.map((g) => g.label)).toEqual(["Empleados"]);
    expect(groups[0].users.map((x) => x.name)).toEqual(["Beto"]);
    expect(archived.map((x) => x.name)).toEqual(["Ana", "Carla"]);
  });
});
