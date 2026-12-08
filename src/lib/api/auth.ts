import "server-only";
import { prisma } from "@/lib/prisma";
import { hasAdminAccess, hasFinanceAccess, type Role } from "@/lib/user-permissions";
import { API_SCOPES, hashApiToken, parseBearerToken } from "@/lib/api/token-format";

/** Quién llama a la API: el usuario dueño del token, con sus permisos de hoy. */
export type ApiActor = {
  tokenId: string;
  /** Nombre del token, congelado en lo que carga (v167). */
  tokenName: string;
  /** Alcances del token (`API_SCOPES`): qué herramientas ve y puede usar. */
  scopes: string[];
  userId: string;
  userName: string;
  role: Role;
  /** Ve las cuentas "Solo Finanzas" (`PaymentMethod.financeOnly`). */
  canSeeFinanceOnly: boolean;
};

export type ApiAuthResult = { ok: true; actor: ApiActor } | { ok: false; status: 401 | 403; error: string };

/** No se reescribe `lastUsedAt` en cada llamada: alcanza con saberlo al minuto. */
const LAST_USED_RESOLUTION_MS = 60_000;

/**
 * Autentica un pedido a `/api/mcp` o `/api/v1/*` con `Authorization: Bearer
 * <token>` (v165). El token tiene que estar vigente (no revocado), tener el
 * alcance pedido, y su usuario seguir activo y con acceso admin: si lo
 * desactivan, le bajan el rol o lo borran, el token deja de andar solo.
 */
export async function authenticateApiRequest(req: Request, scope: string = API_SCOPES.read): Promise<ApiAuthResult> {
  const raw = parseBearerToken(req.headers.get("authorization"));
  if (!raw) return { ok: false, status: 401, error: "Falta el token: mandá Authorization: Bearer andes_…" };

  const token = await prisma.apiToken.findUnique({
    where: { tokenHash: hashApiToken(raw) },
    include: { user: { select: { id: true, name: true, role: true, owner: true, active: true } } },
  });
  if (!token || token.revokedAt) return { ok: false, status: 401, error: "Token inválido o revocado." };
  const user = token.user;
  if (!user || !user.active || !hasAdminAccess(user.role)) {
    return { ok: false, status: 403, error: "El usuario del token ya no tiene acceso de administrador." };
  }
  if (!token.scopes.includes(scope)) return { ok: false, status: 403, error: `El token no tiene el alcance "${scope}".` };

  const now = Date.now();
  if (!token.lastUsedAt || now - token.lastUsedAt.getTime() > LAST_USED_RESOLUTION_MS) {
    await prisma.apiToken.update({ where: { id: token.id }, data: { lastUsedAt: new Date(now) } }).catch(() => {});
  }

  return {
    ok: true,
    actor: {
      tokenId: token.id,
      tokenName: token.name,
      scopes: token.scopes,
      userId: user.id,
      userName: user.name,
      role: user.role,
      canSeeFinanceOnly: hasFinanceAccess(user.role, user.owner),
    },
  };
}
