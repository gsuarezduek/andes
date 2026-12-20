"use server";

import { z } from "zod";
import bcrypt from "bcryptjs";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { requireAdmin } from "@/lib/auth-helpers";
import { getActorPerm, getUserPerm } from "@/lib/user-access";
import { hasAdminAccess, userManagementError } from "@/lib/user-permissions";

export type FormState = { error?: string };

const baseSchema = z.object({
  name: z.string().trim().min(1, "El nombre es obligatorio"),
  email: z.email("Email inválido"),
  role: z.enum(["admin", "empleado", "finanzas", "observador"]),
  active: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  hasSchedule: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
  taskStreak: z.preprocess((v) => v === "on" || v === "true", z.boolean()),
});

function readBase(formData: FormData) {
  return baseSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    role: formData.get("role"),
    active: formData.get("active"),
    hasSchedule: formData.get("hasSchedule"),
    taskStreak: formData.get("taskStreak"),
  });
}

export async function createUser(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  const parsed = readBase(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }
  const actor = await getActorPerm(admin);
  const denied = actor && userManagementError(actor, null, parsed.data.role);
  if (!actor || denied) return { error: denied ?? "Sin permiso." };
  const password = String(formData.get("password") ?? "");
  if (password.length < 6) {
    return { error: "La contraseña debe tener al menos 6 caracteres." };
  }

  try {
    await prisma.user.create({
      data: {
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        role: parsed.data.role,
        active: parsed.data.active,
        hasSchedule: parsed.data.hasSchedule,
        taskStreak: parsed.data.taskStreak,
        passwordHash: await bcrypt.hash(password, 10),
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { error: "Ya existe un usuario con ese email." };
    }
    throw e;
  }

  revalidatePath("/users");
  redirect("/users");
}

/**
 * Borra un usuario definitivamente (a diferencia de desactivarlo, que ya
 * existía). Requiere que ya esté inactivo — mismo criterio que archivar un
 * vehículo: primero se saca de circulación, después se puede borrar. Los
 * eventos puramente operativos sin valor legal (logins, tokens de
 * recuperación) se borran junto con el usuario — no hace falta conservarlos
 * una vez que la cuenta ya no existe.
 *
 * Toda otra referencia al usuario (inspecciones firmadas, ediciones de
 * condiciones, notas de equipo, Caja, daños, tareas, WhatsApp) queda intacta:
 * la FK se pone en null pero cada fila ya guardó el nombre congelado al
 * momento del hecho (`*Name` — ver v34 en docs/features), así que sigue
 * mostrándose igual aunque el usuario ya no exista. El catch de P2003 abajo
 * es solo una red defensiva por si en el futuro se agrega una relación
 * obligatoria a `User` sin el mismo patrón.
 */
export type DeleteUserState = { error?: string };

export async function deleteUser(id: string): Promise<DeleteUserState> {
  const admin = await requireAdmin();
  if (id === admin.id) {
    return { error: "No podés borrar tu propio usuario." };
  }

  const user = await prisma.user.findUnique({ where: { id }, select: { active: true, role: true, owner: true } });
  if (!user) return {};
  const actor = await getActorPerm(admin);
  const denied = actor && userManagementError(actor, { id, role: user.role, owner: user.owner });
  if (!actor || denied) return { error: denied ?? "Sin permiso." };
  if (user.active) {
    return { error: "Primero desactivá el usuario — recién ahí se puede borrar." };
  }

  try {
    await prisma.$transaction([
      prisma.loginEvent.deleteMany({ where: { userId: id } }),
      prisma.passwordResetToken.deleteMany({ where: { userId: id } }),
      prisma.user.delete({ where: { id } }),
    ]);
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2003") {
      return {
        error:
          "No se puede borrar: tiene inspecciones u otra actividad registrada en el sistema. Dejalo inactivo en su lugar.",
      };
    }
    throw e;
  }

  revalidatePath("/users");
  redirect("/users");
}

export async function updateUser(
  id: string,
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const admin = await requireAdmin();
  const parsed = readBase(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Datos inválidos" };
  }

  const [actor, target] = await Promise.all([getActorPerm(admin), getUserPerm(id)]);
  if (!actor || !target) return { error: "Usuario no encontrado." };
  const denied = userManagementError(actor, target, parsed.data.role);
  if (denied) return { error: denied };

  // Evitar que el admin se auto-bloquee o se quite el acceso de nivel admin.
  if (id === admin.id) {
    if (!parsed.data.active) return { error: "No podés desactivar tu propio usuario." };
    if (!hasAdminAccess(parsed.data.role)) {
      return { error: "No podés quitarte el acceso de administrador." };
    }
  }

  const password = String(formData.get("password") ?? "");
  if (password.length > 0 && password.length < 6) {
    return { error: "La contraseña debe tener al menos 6 caracteres." };
  }

  try {
    await prisma.user.update({
      where: { id },
      data: {
        name: parsed.data.name,
        email: parsed.data.email.toLowerCase(),
        role: parsed.data.role,
        active: parsed.data.active,
        hasSchedule: parsed.data.hasSchedule,
        taskStreak: parsed.data.taskStreak,
        ...(password.length >= 6
          ? { passwordHash: await bcrypt.hash(password, 10) }
          : {}),
      },
    });
  } catch (e) {
    if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002") {
      return { error: "Ya existe un usuario con ese email." };
    }
    throw e;
  }

  revalidatePath("/users");
  redirect("/users");
}
