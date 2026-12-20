import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { getActorPerm } from "@/lib/user-access";
import { userManagementError } from "@/lib/user-permissions";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { compactControlClass } from "@/components/ui/fields";
import { SectionHeading } from "@/components/ui/section-heading";
import { userRoleLabels, userRoleBadgeTone, loginDeviceLabels } from "@/lib/labels";
import { formatDateTime } from "@/lib/datetime";
import { RolesAccessSection } from "./roles-access-section";
import { SettingsBackLink } from "@/components/settings/settings-back-link";

export const metadata: Metadata = { title: "Usuarios — Andes" };

const LOGIN_EVENTS_LIMIT = 200;

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{ loginUser?: string }>;
}) {
  const admin = await requireAdmin();
  const actor = await getActorPerm(admin);
  const { loginUser } = await searchParams;

  const [users, loginEvents] = await Promise.all([
    prisma.user.findMany({ orderBy: { name: "asc" } }),
    prisma.loginEvent.findMany({
      where: loginUser ? { userId: loginUser } : undefined,
      orderBy: { createdAt: "desc" },
      take: LOGIN_EVENTS_LIMIT,
      include: { user: { select: { name: true } } },
    }),
  ]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <SettingsBackLink />
          <h1 className="text-2xl font-bold tracking-tight">Usuarios</h1>
          <p className="text-sm text-foreground/60">{users.length} en total</p>
        </div>
        <ButtonLink href="/users/new">Nuevo</ButtonLink>
      </div>

      {actor?.owner && <RolesAccessSection />}

      <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
        {users.map((u) => {
          const editable = Boolean(actor) && !userManagementError(actor!, u);
          const rowClass = "flex items-center gap-3 px-4 py-3";
          const content = (
            <>
              <div className="flex-1">
                <p className="font-medium">{u.name}</p>
                <p className="text-sm text-foreground/60">{u.email}</p>
              </div>
              {!u.active ? <Badge tone="red">Inactivo</Badge> : null}
              {u.hasSchedule ? <Badge tone="emerald">Con horario</Badge> : null}
              {!u.taskStreak ? <Badge tone="neutral">Sin racha</Badge> : null}
              {u.owner ? <Badge tone="violet">Propietario</Badge> : null}
              <Badge tone={userRoleBadgeTone[u.role]}>{userRoleLabels[u.role]}</Badge>
            </>
          );
          return (
            <li key={u.id}>
              {editable ? (
                <Link
                  href={`/users/${u.id}/edit`}
                  className={`${rowClass} transition-colors hover:bg-foreground/[0.03]`}
                >
                  {content}
                </Link>
              ) : (
                <div className={rowClass}>{content}</div>
              )}
            </li>
          );
        })}
      </ul>

      <div className="flex flex-col gap-3 border-t border-foreground/10 pt-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <SectionHeading>Historial de logins</SectionHeading>
          <form className="flex items-center gap-2">
            <select
              name="loginUser"
              defaultValue={loginUser ?? ""}
              className={compactControlClass}
            >
              <option value="">Todos los usuarios</option>
              {users.map((u) => (
                <option key={u.id} value={u.id}>
                  {u.name}
                </option>
              ))}
            </select>
            <button className="h-10 rounded-lg border border-foreground/15 px-4 text-sm font-medium">
              Filtrar
            </button>
            {loginUser ? (
              <Link href="/users" className="text-xs font-medium text-foreground/60 underline">
                Limpiar
              </Link>
            ) : null}
          </form>
        </div>

        {loginEvents.length === 0 ? (
          <p className="text-sm text-foreground/60">Sin logins registrados.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-foreground/10 overflow-hidden rounded-xl border border-foreground/10">
            {loginEvents.map((ev) => (
              <li key={ev.id} className="flex items-center gap-3 px-4 py-3">
                <div className="flex-1">
                  <p className="font-medium">{ev.user.name}</p>
                  <p className="text-sm text-foreground/60">{formatDateTime(ev.createdAt)}</p>
                </div>
                <Badge tone={ev.device === "mobile" ? "blue" : "neutral"}>
                  {loginDeviceLabels[ev.device]}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </div>

    </div>
  );
}
