import type { UserRole } from "@prisma/client";

/**
 * Grupos de /users (pedido del dueño, v258): primero los empleados, después
 * los admins, finanzas, socios y al final el propietario (el flag `owner`,
 * sea cual sea su rol), cada grupo por nombre. Los inactivos no van en los
 * grupos: quedan aparte, como «Archivados». Módulo puro.
 */
export type UserGroupKey = UserRole | "owner";

export const USER_GROUPS: { key: UserGroupKey; label: string }[] = [
  { key: "empleado", label: "Empleados" },
  { key: "admin", label: "Administradores" },
  { key: "finanzas", label: "Finanzas" },
  { key: "observador", label: "Socios" },
  { key: "owner", label: "Propietario" },
];

type GroupableUser = { role: UserRole; owner: boolean; active: boolean; name: string };

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name, "es");

export function groupUsersByRole<T extends GroupableUser>(
  users: T[],
): { groups: { key: UserGroupKey; label: string; users: T[] }[]; archived: T[] } {
  const active = users.filter((u) => u.active);
  const groups = USER_GROUPS.map((g) => ({
    ...g,
    users: active.filter((u) => (g.key === "owner" ? u.owner : !u.owner && u.role === g.key)).sort(byName),
  })).filter((g) => g.users.length > 0);
  return { groups, archived: users.filter((u) => !u.active).sort(byName) };
}
