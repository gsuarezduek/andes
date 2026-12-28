---
paths:
  - "src/lib/api/**"
  - "src/app/api/v1/**"
  - "src/app/api/mcp/**"
  - "src/app/*/settings/api-tokens/**"
---

# API y MCP para agentes

- **API para agentes** (v165): un dato nuevo que se exponga a agentes va como herramienta en `src/lib/api/tools/<área>.ts` y se suma a `READ_TOOLS` (`src/lib/api/read-tools.ts`), que sirve a la vez al MCP y al REST; reusa la consulta de la pantalla y filtra las cuentas "Solo Finanzas" según `actor.canSeeFinanceOnly`. Una herramienta que escriba necesita un alcance nuevo en `API_SCOPES` (`src/lib/api/token-format.ts`), no se suma a `read`, va en `WRITE_TOOLS` y reusa el alta de la pantalla (v167: `createMovement`, `src/lib/cash-movement-create.ts`).
