import NextAuth from "next-auth";
import { authConfig } from "@/auth.config";

// El proxy (ex-middleware) corre en el edge: usa solo authConfig (sin Prisma/bcrypt).
export default NextAuth(authConfig).auth;

export const config = {
  // Protege todo menos assets estáticos, el endpoint de auth y archivos PWA.
  matcher: [
    // `api/sync`, `api/daily-summary`, `api/check-alerts` y `api/competitor-prices` se excluyen
    // del proxy: los llama el cron sin sesión y se autentican con
    // CRON_SECRET dentro del route handler.
    // `sign` / `api/sign` también se excluyen: el cliente firma en su propio
    // teléfono, sin sesión; se validan por el id no adivinable + expiración +
    // un solo uso dentro de cada handler (firma remota, Fase 10).
    // `forgot-password` / `reset-password` también son públicas por
    // definición (recuperar contraseña sin sesión); se validan por token
    // no adivinable + expiración + un solo uso (mismo criterio que la firma).
    // `api/webhooks/whatsapp` también se excluye: lo llama Chakra sin sesión,
    // se autentica por firma HMAC dentro del propio handler (ver
    // src/lib/whatsapp/chakra.ts).
    // `api/mcp` y `api/v1` también se excluyen: los llaman agentes sin
    // sesión, con un token de API validado en cada handler (v165,
    // src/lib/api/auth.ts).
    // `r/` (links de reserva del bot, v172) también: lo abre el cliente desde
    // WhatsApp, sin sesión; se valida por el código no adivinable + vencimiento.
    // Va con la barra para no excluir otras rutas que empiezan con "r".
    // `d/` (comprobante mandado por WhatsApp, v237) también: lo bajan Meta y
    // el cliente sin sesión; se valida por el id no adivinable + `publicUntil`.
    // `.well-known/` también: ahí buscan los agentes un inicio de sesión OAuth,
    // que no hay; se contesta un 404 corto en vez de mandarlos al login (v301).
    "/((?!\\.well-known/|api/auth|api/sync|api/daily-summary|api/check-alerts|api/competitor-prices|api/webhooks/whatsapp|api/mcp|api/v1|r/|d/|sign|api/sign|forgot-password|reset-password|_next/static|_next/image|favicon.ico|icon.svg|manifest.webmanifest|sw.js).*)",
  ],
};
