# API y MCP para agentes

> Acceso de agentes y rutinas a Andes sin el login del navegador: tokens, servidor MCP (`/api/mcp`) y REST (`/api/v1`).
>
> Orden cronológico: si algo más nuevo contradice lo anterior, manda lo nuevo.

## v165 — Acceso de solo lectura para agentes (MCP + REST) a reservas y Caja

Pedido del dueño ("lo que más ayudaría"): que las rutinas no dependan del login en el navegador. Primer paso de la integración MCP.
- **Tokens** (`ApiToken`, migración `add_api_tokens`): Configuración → **Acceso para agentes** (`/settings/api-tokens`). Un usuario con acceso admin crea un token para sí mismo (`andes_` + 32 bytes aleatorios); se muestra **una sola vez** con la URL del MCP, el comando de Claude Code y un ejemplo de curl. En la base queda solo el SHA-256 y un prefijo visible. Cualquier admin puede revocar cualquiera (queda en la lista como revocado). `lastUsedAt` se actualiza como mucho una vez por minuto.
- **Permisos**: el token actúa con el usuario que lo creó, **leído en cada pedido** (`authenticateApiRequest`, `src/lib/api/auth.ts`): si lo desactivan, le bajan el rol a empleado o lo borran, deja de andar solo. Las cuentas "Solo Finanzas" aparecen solo si ese usuario las ve. Alcance único `read`; nada escribe.
- **Herramientas** (una sola definición, `READ_TOOLS` en `src/lib/api/read-tools.ts`, reusan las consultas de las pantallas): `list_rentals` (rango de fechas por retiro/devolución/solapamiento, estados, búsqueda; con pagos de `computeRentalPayments`), `get_rental` (por id o N° de la web: líneas de pago del contrato, movimientos de Caja vinculados, notas de equipo sin resolver), `list_cash_movements` (como Movimientos, con los filtros de `cash-movement-filter.ts` y totales por moneda), `get_account_balances` (como Saldos, `getOwnAccountBalances`), `list_accounts`, `list_guarantees` (con el filtro de v164). Rangos de hasta 366 días; fechas de entrada en hora de Mendoza, de salida en ISO + local.
- **MCP** (`/api/mcp`): JSON-RPC 2.0 "Streamable HTTP" **sin estado** (cada POST se contesta con JSON; sin SSE ni sesiones: GET/DELETE dan 405). Protocolo propio mínimo y testeado (`src/lib/api/mcp-protocol.ts`: initialize con negociación de versión 2024-11-05…2025-11-25, ping, tools/list con `readOnlyHint`, tools/call con `structuredContent`; un error de uso vuelve como `isError`). Sin dependencia nueva.
- **REST** (`/api/v1/<herramienta>`): GET con query string (tipado por el JSON Schema de la herramienta, `query-args.ts`; listas repitiendo el parámetro o con comas) o POST con JSON. `/api/v1` lista las herramientas con sus schemas. Mismo token: `Authorization: Bearer andes_…`.
- `/api/mcp` y `/api/v1` quedan **fuera del proxy de sesión** (`src/proxy.ts`); el token se valida en cada handler.
- **Conectar**: Claude Code → `claude mcp add --transport http andes https://<app>/api/mcp --header "Authorization: Bearer andes_…"`. Los conectores de claude.ai piden OAuth, que todavía no está (si hace falta, es el próximo paso).
- tsc/lint/1467 tests (+12 en `src/lib/api/__tests__`) y build en verde. Verificado contra la base local: token creado desde la pantalla a 375px, las 6 herramientas por curl (MCP y REST), errores de uso, **cliente oficial `@modelcontextprotocol/sdk` 1.32** (connect, listTools, callTool), revocar desde la pantalla (401 en el acto), token de un empleado y de un admin desactivado (403), empleado redirigido fuera de la pantalla. Datos de prueba borrados. **Desplegado en Railway el 08/12/2026** (commit `0c16567`, migración aplicada): en producción `/api/mcp` y `/api/v1` contestan 401 sin token. Falta crear el primer token real y probar una rutina contra producción.

## v166 — Más consultas para agentes: flota, disponibilidad, alertas, Habitaciones, tareas y Reportes

Pedido del dueño (ya conectó Grok con un token de v165; no hace falta OAuth para eso). Seis herramientas nuevas de solo lectura, todas reusando la consulta de la pantalla:
- `list_vehicles`: flota con estado, km, próximo service, tarifa del día, alquiler en curso y próxima reserva (propia y de terceros).
- `check_availability`: autos libres entre dos fechas (opcional con horas y filtro de modelo), con la cotización de la web. Usa `findAvailableVehicles` del bot (mismos límites: retiro desde hoy, hasta 180 días adelante, rango de 60 días); a diferencia del bot, devuelve todos los autos con patente.
- `get_alerts`: las alertas del Home (`getDashboardData`): devoluciones vencidas, services, reservas sin auto, terminados con saldo.
- `list_room_bookings`: estadías que se pisan con un rango, con cobrado y saldo en la moneda del total (`roomPaidTotal`). Sin espejos ni bloqueos automáticos, salvo que se pidan; se traen 30 días de margen para que la detección de espejos (`findMirroredIds`, en cadena) no cambie en los bordes.
- `list_tasks`: abiertas como en Tareas (`getPendingTasks`, con vencidas y "vence hoy") o terminadas en un rango; filtro por asignado y prioridad. Desde v227 `status` es `open` por defecto (pendientes, en proceso y bloqueadas), o `pending` / `in_progress` / `blocked` / `done`; cada tarea trae `status_label` y sus últimas 5 devoluciones (`comments`, con el motivo de un bloqueo marcado `blocked_reason`). Antes el default era `pending` y significaba todas las abiertas.
- `get_report_summary`: los números de Reportes (`getReports`, respeta "Solo Finanzas") para este mes, el anterior o los últimos 3/6/12/24 meses.
- Las herramientas pasan a un archivo por área (`src/lib/api/tools/`), con las piezas comunes en `tool-kit.ts`; `READ_TOOLS` (`read-tools.ts`) sigue siendo la única lista.
- Verificado contra la base local: las 12 herramientas por REST y MCP, errores de uso (fecha pasada, una sola hora, terminadas sin rango), espejo y bloqueo de Habitaciones ocultos con datos de prueba (borrados). tsc/lint/1467 tests y build en verde. **Desplegado en Railway el 08/12/2026** (commit `1c57ad6`).

## v167 — Agentes que cargan ingresos y egresos en Caja (alcance `cash:write`)

Pedido del dueño: que el agente (Grok) además de consultar pueda cargar movimientos.
- **Permiso aparte**: al crear el token, la casilla «Puede cargar ingresos y egresos en Caja» le suma el alcance `cash:write` (`API_SCOPES` en `token-format.ts`). Sin tildar sigue de solo lectura; los tokens viejos no cambian. La lista muestra «Carga Caja» o «Solo lectura». Para cambiar el permiso se crea otro token.
- **`create_cash_movement`**: ingreso o egreso con cuenta, nota, destino y categoría (egreso), fecha (v163), reserva (id o N° de la web) o estadía, garantía y factura. Pasa por **la misma función que «+ Ingreso / + Egreso»**: el alta salió del Server Action a `createMovement` (`src/lib/cash-movement-create.ts`), con comisión, facturación automática y desverificación de la reserva. Para el agente, además, rechaza las cuentas inactivas y las «Solo Finanzas» que su usuario no ve, valida que la reserva exista y no acepta categoría o destino en un ingreso.
- **Trazabilidad** (migración `add_cash_movement_api_token`): el movimiento queda a nombre del dueño del token, con `apiTokenId` y `apiTokenName` (nombre congelado). En Caja, «Cargado por» dice «vía agente «nombre»», y la API lo devuelve como `created_via_agent`.
- **Sin duplicados**: `request_key` opcional, única por token. Reintentar con la misma clave devuelve el movimiento ya cargado (`created: false`), también si llegan dos pedidos a la vez (índice único).
- El agente no edita ni borra: un error se corrige en Caja. `list_expense_categories` es nueva (de lectura) y `list_accounts` ahora informa `requires_note`.
- MCP: `tools/list` muestra cada herramienta solo al token que tiene su alcance. Las que escriben llevan `readOnlyHint: false`, y las instrucciones del servidor le piden al agente que confirme los datos con el usuario antes de cargar. REST: las que escriben aceptan solo POST (un GET da 405); sin el alcance, 403.
- Verificado contra la base local con datos de prueba (borrados):
  - un token de solo lectura no ve la herramienta y recibe 403 por REST;
  - un ingreso con fecha anterior y comisión del 5 %, que hereda la fecha, vinculado por N° de la web;
  - un reintento con la misma clave no duplica;
  - un egreso en USD con destino proveedor y categoría, y un ingreso con factura;
  - errores: cuenta «Solo Finanzas», inactiva, sin nota, fecha futura, reserva inexistente, dos vínculos, destino propio, monto negativo.
  - Con Playwright a 375px: token con la casilla, «+ Ingreso» desde Caja (regresión del cambio) y el detalle «vía agente».
  - tsc, lint, 1467 tests (protocolo con lectura y escritura) y build en verde.
- **Desplegado en Railway el 08/12/2026** (commit `f668692`, migración aplicada). Falta que el dueño cree un token con «Carga Caja» y pruebe una carga real desde Grok.

## v168 — El agente puede borrar lo que cargó

Pedido del dueño: que Grok pueda deshacer sus propias cargas.
- **`delete_cash_movement`** (mismo alcance `cash:write`, sin token nuevo): borra con el mismo borrado que «Eliminar» de Caja (`applyMovementDelete`). Se lleva la comisión automática, saca la línea de pago de la reserva si la tenía, desverifica la reserva o estadía y deja el motivo (obligatorio) en el historial.
- **Límites** (`agentDeleteBlocker`, `src/lib/api/agent-delete.ts`, con tests):
  - solo lo que cargó **ese mismo token**: nada cargado por personas, por otro token, ni una comisión suelta;
  - dentro de las **24 h desde la carga real** (`recordedAt` si tenía fecha anterior);
  - nadie del equipo lo editó;
  - además, igual que en Caja, no si está facturado o es una garantía resuelta.
- Queda como «Eliminado por: <dueño> · vía agente «token»» en «Movimientos eliminados» y en el historial, sin migración (nombre congelado).
- `list_cash_movements` suma `only_this_agent` para que el agente encuentre lo que cargó. En MCP, `delete_cash_movement` va con `destructiveHint: true` (`ApiTool.destructive`). Por REST, solo POST.
- Verificado contra la base local:
  - por REST y MCP: borra el movimiento y su comisión, con el historial correcto;
  - rechaza lo de otro token, la comisión suelta, el pedido sin motivo, uno ya borrado, uno de más de 24 h, uno editado por una persona y uno facturado;
  - deja borrar uno cargado hoy con fecha anterior;
  - Caja a 375px muestra los borrados «vía agente».
  - Datos de prueba borrados. tsc, lint, 1472 tests (+5) y build en verde.
- **Desplegado en Railway el 08/12/2026** (commit `a5785b9`).

## v190 — Agentes: rendimientos de fondos y corrección de movimientos

Pedido del dueño: que el agente de MDZ (token con «Carga Caja») cargue rendimientos sin que salgan como ingreso ni con la comisión de SAS Mercado Pago, y que corrija fechas y categorías al conciliar. Migración `agent_fund_yields_and_edits`.
- **Mismo alcance `cash:write`** (sin token nuevo, igual que v168): todo token con «Carga Caja» ve las herramientas nuevas. `list_fund_yields` es de lectura (`read`).
- **`create_fund_yield`**: `FundMovement` `yield`, el mismo modelo de «Cargar saldo real» (v159), con el alta compartida en `createFundYield` (`src/lib/fund-yield.ts`, que ahora usa también la pantalla). Suma al saldo y al Neto de Reportes como rendimiento, nunca genera comisión. Fecha hasta 366 días atrás (`recordedAt` guarda la carga real), `request_key` obligatoria e idempotente, `apiTokenId`/`apiTokenName` como en Caja. La cuenta tiene que tener fondos habilitados, igual que en la pantalla. En el historial de la cuenta y del fondo se ve «vía agente».
- **`delete_fund_yield`**: mismas reglas que `delete_cash_movement` (`agentDeleteBlocker`: mismo token, 24 h), soft delete con el motivo.
- **`update_cash_movement`**: solo fecha, categoría (egresos) y detalle, sobre cualquier movimiento (también los de personas). Rechaza garantías, la fecha de una comisión suelta y cualquier otro campo (`strict`). La fecha conserva la hora del movimiento (`resolveMovementRedate`) y mueve la de su comisión automática; no crea comisiones. Historial con motivo, «vía agente» y `CashMovementEdit.apiTokenId`; una edición del mismo token no cuenta como «la editó alguien del equipo» para borrar. No desverifica la reserva (no cambia plata).
- **Fix de Caja (web y pedidos aprobados):** editar un movimiento recalcula o elimina su comisión, pero **nunca crea una nueva** (`createIfMissing: false`). Antes, corregir el monto de un «Rendimiento MP» cargado como ingreso le volvía a generar la comisión borrada a mano (reproducido contra la base local: $ 7,41 de más). Efecto lateral, a confirmar con el dueño: pasar un ingreso de Efectivo a una cuenta con comisión tampoco la genera.
- Verificado contra la base local con la app levantada, por MCP («SAS Mercado Pago QA v190» 0,6 %, datos borrados después): rendimiento de $ 1 → saldo $ 9.940 → $ 9.941, sin comisión, Reportes con rendimientos $ 1 y el Neto +$ 1 (ingresos sin cambios); reintento con la misma clave no duplica; borrado → saldo $ 9.940. Cambio de fecha de un ingreso con comisión: las dos al mismo día, sigue habiendo una comisión. Errores: fecha futura o de más de un año, cero, sin `request_key`, cuenta sin fondos, borrar lo de una persona, editar garantía/comisión/categoría de ingreso, `amount`. Línea «vía agente» a 375px con Playwright. tsc, lint y tests en verde. **Desplegado en Railway el 12/12/2026** (deploy de `b55a1fd`, migración `agent_fund_yields_and_edits` aplicada). No se probó en producción.

## v270 — Agentes: precios en USD de la web (alcance `pricing:write`)

- **Pedido del dueño:** que su agente de IA vea, cargue y edite los precios en USD.
- **Lectura** (todo token):
  - `get_usd_pricing`: precios por modelo (USD y pesos), precio de 1 día de la web hoy, meses de alta por año, fines de semana largos, dólar de precios, avisos, estado de la publicación con lo que se mandaría (`would_publish`) y los últimos cambios;
  - `get_usd_price_preview`: hasta 62 días, la categoría de cada día y, por modelo, USD, pesos y lo que cobra hoy la web.
- **Escritura**, con la casilla nueva «Puede cargar y publicar los precios en USD de la web» al crear el token (badge «Precios USD»):
  - `set_usd_model_prices` (lo que no se manda queda igual);
  - `set_high_season_months`, `add_long_weekend`, `remove_long_weekend`;
  - `set_pricing_dollar` (fijo o automático);
  - `publish_usd_prices_to_web`, que espera a que termine. Las instrucciones le piden al agente mostrar `would_publish` y confirmar antes.

  «Restaurar la web de antes» sigue solo en la pantalla.
- **Misma validación que la pantalla:** salió de las Server Actions a `src/lib/usd-pricing/edit.ts`, que usan las dos. El historial queda como «<usuario> · vía agente «token»». Sin migración: los alcances son texto.
- **Verificado por MCP y REST** contra la app local y una web falsa (tokens de prueba borrados):
  - el token de solo lectura ve 2 herramientas y el de precios, 8; REST con solo lectura da 403;
  - cargas completas y parciales, meses, fines de semana largos (alta y baja), dólar manual con decimales y publicación;
  - errores: decimales, modelo inexistente, campo desconocido, más de US$ 10.000, mes 13, más de 31 días, manual sin valor, sin permiso.
- tsc, lint, build y 2054 tests en verde.
- **Desplegado** en Railway el 21/12/2026 junto con v269 (sin migración). Falta que el dueño cree el token y lo pruebe con su agente.
- **v273:** `get_usd_pricing` trae `web_dollar` (dólar que tiene la web, si falta mandar algo y el aviso de retiros lejanos) y `set_web_usd_notice` (alcance `pricing:write`) prende o apaga ese aviso. Ver `sync-vikrentcar.md`.
