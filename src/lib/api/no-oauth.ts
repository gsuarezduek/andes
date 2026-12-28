/**
 * Respuesta para los clientes MCP que buscan un inicio de sesión OAuth
 * (`/.well-known/oauth-protected-resource` y similares). Andes no tiene OAuth:
 * se entra con un token de API (v165). Un 404 corto es lo que el estándar
 * espera; antes estos pedidos terminaban cargando la pantalla de login (v301).
 */
export function noOAuthResponse(): Response {
  return Response.json({ error: "not_found" }, { status: 404, headers: { "Cache-Control": "public, max-age=3600" } });
}
