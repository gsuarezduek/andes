import Link from "next/link";
import type { Metadata } from "next";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { getActorPerm } from "@/lib/user-access";
import type { User } from "@prisma/client";
import { userManagementError, type UserPerm } from "@/lib/user-permissions";
import { Badge } from "@/components/ui/badge";
import { ButtonLink } from "@/components/ui/button";
import { compactControlClass } from "@/components/ui/fields";
import { SectionHeading } from "@/components/ui/section-heading";
import { loginDeviceLabels } from "@/lib/labels";
import { SectionTitle } from "@/components/ui/section-title";
import { groupUsersByRole } from "@/lib/user-groups";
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

  const { groups, archived } = groupUsersByRole(users);
  const activeCount = users.length - archived.length;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-end justify-between gap-3">
        <div>
          <SettingsBackLink />
          <h1 className="text-2xl font-bold tracking-tight">Usuarios</h1>
          <p className="text-sm text-foreground/60">
            {activeCount} {activeCount === 1 ? "activo" : "activos"}
            {archived.length > 0 ? ` · ${archived.length} ${archived.length === 1 ? "archivado" : "archivados"}` : ""}
          </p>
        </div>
        <ButtonLink href="/users/new">Nuevo</ButtonLink>
      </div>

      {actor?.owner && <RolesAccessSection />}

      {/* Agrupados por rol en vez de una etiqueta por fila; los inactivos,
          aparte como archivados (pedido del dueño, v258). */}
      {groups.map((group) => (
        <section key={group.key} className="flex flex-col gap-2">
          <SectionTitle>
            {group.label} ({group.users.length})
          </SectionTitle>
          <UserList users={group.users} actor={actor} />
        </section>
      ))}

      {archived.length > 0 && (
        <details className="flex flex-col gap-2">
          <summary className="cursor-pointer text-sm font-semibold uppercase tracking-wide text-foreground/60">
            Archivados ({archived.length})
          </summary>
          <p className="mt-2 text-sm text-foreground/60">
            Usuarios inactivos: no pueden entrar. Para reactivar uno, abrilo y tildá «Usuario activo».
          </p>
          <div className="mt-2">
            <UserList users={archived} actor={actor} />
          </div>
        </details>
      )}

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

function UserList({ users, actor }: { users: User[]; actor: UserPerm | null }) {
  return (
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
            {u.active && u.hasSchedule ? <Badge tone="emerald">Con horario</Badge> : null}
            {u.active && !u.taskStreak ? <Badge tone="neutral">Sin racha</Badge> : null}
          </>
        );
        return (
          <li key={u.id}>
            {editable ? (
              <Link href={`/users/${u.id}/edit`} className={`${rowClass} transition-colors hover:bg-foreground/[0.03]`}>
                {content}
              </Link>
            ) : (
              <div className={rowClass}>{content}</div>
            )}
          </li>
        );
      })}
    </ul>
  );
}
