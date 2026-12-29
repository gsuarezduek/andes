# Plataforma, UI general y configuración

> Auditoría v12 (seguridad, UX, performance), nube y limpieza de archivos, paleta de comandos, tema, navegación, correos.
>
> Historial movido desde `CLAUDE.md` el 2026-11-25, sin cambios de contenido. Orden cronológico: si algo más nuevo contradice lo anterior, manda lo nuevo. Hay números de versión repetidos (dos secciones distintas con el mismo vN).

## v12 — Auditoría integral: seguridad, UX del wizard, Configuración/Reportes/Caja, arquitectura y performance

Tanda grande nacida de una auditoría completa del código (backlog de ~70 hallazgos, códigos `SEC-`/`UX-`/`UI-`/`COD-`/`ARQ-`/`PERF-`/`PROD-`). Cada ítem se implementó y desplegó por separado (build/lint/tests en verde en cada uno; UI verificada en navegador, 375px cuando correspondía). Resumen por área (código entre paréntesis para cruzar contra `git log`):

- **Seguridad:**
  - **SEC-03:** la liquidación/pricing de la devolución se recalcula **server-side** antes de persistir — ya no se confía en el monto final que manda el cliente.
  - **SEC-04:** los pagos de entrega/devolución exigen monto positivo (cerraba un caso límite de descuento >100% dejando un pago negativo).
  - **SEC-05:** headers de seguridad nuevos en `next.config.ts` (CSP, `X-Frame-Options: DENY`, `X-Content-Type-Options: nosniff`, `Referrer-Policy`, `Permissions-Policy` acotado a cámara/geolocalización propias). Fix inmediato: `connect-src` necesitaba `data:` — sin eso, `fetch()` sobre una `data:` URI (así se sube la firma local del wizard) fallaba en silencio.
  - **SEC-06:** rate limiting básico (5 pedidos/15 min por IP) en `/forgot-password` — sin límite, un script podía agotar la cuota de Resend.
  - **fix(deps):** Next.js 16.2.10→16.3.0 y next-auth beta.31→32 por CVEs reales (next-auth: fail-open crítico en el chequeo de auth; Next.js: SSRF/DoS en Server Actions, bypass de proxy con Turbopack). `npm audit`: 5 vulnerabilidades → 0.
  - **fix(uploads):** `/api/uploads` detecta el Content-Type real por los primeros bytes (magic numbers), no por lo que declara el cliente — cerraba un vector de XSS almacenado (subir un archivo con Content-Type falsificado). `/api/media` suma `X-Content-Type-Options: nosniff`.
  - **fix(rentals):** doble entrega/devolución por carrera (dos empleados, doble-tap, reintento de la cola offline) — `@@unique([rentalId, type])` en `Inspection` + guard que atrapa el conflicto y devuelve un resultado normal en vez de reventar.
- **Flujo de entrega/devolución (wizard):**
  - **UX-02:** confirmación de dos pasos al marcar service/arreglo (antes cancelaba la reserva y bloqueaba el auto con un solo click).
  - **UX-07:** elegir fotos de la galería además de la cámara (fotos generales, de cada daño, y en "Agregar daño" del perfil del vehículo).
  - **UX-08:** los pasos "Condiciones" (5 sub-secciones) y "Comparación/Liquidación" (2) pasan a pestañas (`TabBar`, antes `SubStepTabs`) — menos scroll en 375px, mismo conteo de pasos del wizard.
  - **UX-09:** la barra de progreso del wizard es clicable (saltar a cualquier paso ya visitado); saltar antes de "Firma" con una firma ya hecha la invalida.
  - **fix:** la firma (local o remota) se invalida si se editan datos después de firmar — incluye cancelar el pedido remoto server-side (antes quedaba `pending` y un cliente con la página abierta podía firmarlo igual).
  - **fix:** el resumen de firma remota usaba `maxFuel` hardcodeado en 8; ahora usa el real del vehículo (hasta 16 líneas).
  - **fix:** lock síncrono contra doble-submit del botón final (un doble-tap con señal inestable podía disparar el guardado dos veces antes de que SEC-03/el guard de arriba entraran en juego).
  - **fix:** targets táctiles del selector de nafta a 44px mínimo (autos con hasta 16 líneas quedaban con botones muy chicos).
  - **fix:** la cola de subida offline ya no se traba para siempre si un solo ítem tiene un error no transitorio — reintentos por ítem, error accionable en vez de "Pendiente" indefinido.
  - **COD-11:** el armado del payload final del wizard se extrae a una función pura en `logic.ts`, separada del control de flujo del guardado.
- **Configuración, Reportes y Caja:**
  - **UX-12:** feedback visible (`SavedBanner`) al guardar Condiciones/Correos.
  - **UX-13:** el botón de sync manual del header muestra el resultado real (verde/ámbar/rojo con mensaje) en vez de un ✓ verde fijo aunque el sync hubiera fallado.
  - **UX-19:** confirmación al "marcar reparado" (antes un solo click); aclaración de que Caja y Caja fuerte son cosas distintas.
  - **UX-21:** auditoría de cambios en Condiciones económicas — historial de quién cambió qué y cuándo (`ConditionSettingsEdit`, mismo patrón que Caja).
  - **UX-22:** selector de período (3/6/12/24 meses) y orden por columna en Reportes; export CSV nuevo en Caja.
  - **feat(caja):** "Origen/Destino" en Pagos (cuenta propia obligatoria → cuenta ajena opcional); Caja fuerte (efectivo físico, separado de `CashMovement`) + botón único de guardar en Medios de pago.
  - **COD-09:** diff de detalle+monto para el historial de ediciones extraído a `movement-audit.ts` (antes duplicado en `cash.ts`/`safe.ts`).
  - **COD-06/COD-07:** Reportes reconcilia el KPI de ingresos/costos contra la tabla "por vehículo" (antes el KPI sumaba autos archivados y la tabla los excluía); el sync ya no reasigna una reserva nueva a un vehículo archivado.
- **Arquitectura y calidad de código:**
  - **ARQ-01:** 7 módulos de servidor (prisma, cash, safe, queries) marcados `"server-only"`.
  - **ARQ-05:** documentado en el schema el límite de multi-sucursal de `ConditionSettings`/`EmailSettings` (singleton `id=1`).
  - Varias unificaciones de UI duplicada (sin cambios visuales, verificadas en navegador): `ToggleButton` (UI-01), `TeamNotesSection` de vehículo/reserva (UI-05), "positivo" unificado a emerald (UI-09, sacando `green` suelto), `Row`/`CompareRow`, ícono de editar + tarjeta de confirmar borrado, modales hand-rolled migrados a `<Modal>` (foco atrapado, Escape, `role="dialog"`), emojis funcionales (📷/🖼️/✕) reemplazados por íconos SVG, formulario de service/arreglo duplicado, inputs/formularios divergentes unificados en `fields.tsx` (UI-02).
  - **fix(acta):** loguea si falla la descarga de firma/fotos al generar el PDF (antes fallaba en silencio y el acta se mandaba sin la evidencia); 3 títulos que quedaban hardcodeados en español pasan al diccionario i18n.
  - **fix(app):** `error.tsx` global nuevo (no existía ninguno en toda la app) + manejo de error inline en acciones críticas (eliminar reserva, fusionar duplicado, archivar vehículo) para mostrar el motivo del rechazo en vez de la pantalla de error técnica de Next.
  - **fix(settings):** confirmación de dos pasos al borrar un medio de pago o un ítem de checklist.
  - **fix(nav):** Reportes/Usuarios/Configuración suben a la barra principal (antes enterrados en el dropdown de cuenta, sin pista visual).
- **Performance:**
  - **PERF-01:** `signature_pad` pasa a `import()` dinámico (antes en el bundle inicial de los 7 pasos del wizard, aunque solo lo usa "Firma").
  - **ARQ-02 / PERF-02:** en `reports.ts`, el costo de mantenimiento por vehículo pasa de traer cada registro a un `groupBy` agregado en la base (acotado al tamaño de la flota); `getReports()` se cachea (`unstable_cache`, 60s, sin invalidación por tag — es analítica de admin, tolera hasta 1 minuto desactualizado). El dashboard de Home (`getDashboardData`) queda **a propósito sin caché**: es el estado operativo del día, necesita reflejar cambios al instante.
- **UX-24 (nuevo, no viene de la auditoría original):** resumen diario de alertas vencidas (devoluciones + service) por email al admin. Endpoint `POST /api/daily-summary` (autenticado por `CRON_SECRET`, mismo criterio que `/api/sync`) + botón manual "Enviar resumen ahora" en `/sync` (admin) para probarlo. **Falta programar el cron diario en Railway** (ver pendientes abajo).

**No implementado — PROD-03 (plantillas de condiciones económicas por modelo/segmento):** requiere una decisión de producto antes de tocar el schema (hoy `ConditionSettings` es un singleton global, sin concepto de segmento en `Vehicle`). Opciones evaluadas con el dueño, sin definir todavía: (a) agregar un campo "segmento" al vehículo + una plantilla por segmento, (b) una plantilla opcional por cada marca+modelo exacto (sin campo nuevo, pero con hasta 14 plantillas), o (c) override de condiciones directo en la ficha de cada auto, sin entidad de plantilla. **Pendiente de decisión.**

**Ítems de prioridad "Baja" del backlog, sin implementar:** UX-16, UX-17, UX-20, UX-23; UI-08, UI-11, UI-12, UI-13, UI-14; COD-08, COD-10, COD-12, COD-13; ARQ-03, ARQ-04, ARQ-06; PERF-03, PERF-04, PERF-05, PERF-06; SEC-07, SEC-08; PROD-05.

## v56 — Configuración → Nube (uso de base de datos y archivos)

Página admin `/settings/cloud` para ver cuánto espacio usan la base de datos y el almacenamiento de archivos. tsc/lint/tests en verde; **sin probar en navegador** (en local no hay R2, muestra "sin R2 configurado"). Sin migración.

- **Archivos (R2):** `getFileUsage` (`src/lib/cloud-usage.ts`) lista el bucket completo (`ListObjectsV2` paginado, a demanda) y suma bytes/cantidad por tipo según la clave (`categorizeKey`: fotos, daños, videos, firmas, documentos, actas, WhatsApp). Barra contra los 10 GB del plan gratuito de R2 (`R2_FREE_TIER_BYTES`).
- **Base de datos:** `getDatabaseUsage` con `pg_database_size` + las 8 tablas más pesadas (`pg_total_relation_size`, filas estimadas). Sin barra: Railway factura por uso, no hay tope fijo.
- Ítem "Nube" en `/settings`.

## v56 — Limpiar archivos de la nube (descargar, comprimir, eliminar)

Herramienta admin en **Configuración → Nube → "Limpiar archivos"** (`/settings/cloud/cleanup`) para liberar espacio de R2 por rango de fechas y categoría. Construida y **verificada de punta a punta en navegador (375px) contra la base y el storage locales** con datos sembrados (casos elegibles y no elegibles); build/lint/tsc/tests en verde (+40 tests). Migración `add_storage_cleanup` **aplicada solo en local, sin desplegar todavía** (el Pre-Deploy de Railway la corre sola). **Falta:** probar en prod con archivos reales — el ahorro de compresión medido en local usó imágenes de ruido sintético (muy comprimibles); con fotos reales va a ser bastante menor.

- **Flujo**: el admin elige **desde/hasta** (obligatorias) y categorías → "Buscar archivos" muestra, por acción, cuántos archivos y cuánto pesan → **Descargar** (ZIP por partes de hasta 250 MB, carpeta por reserva/conversación, streaming con `fflate`), **Comprimir** y **Eliminar**. Historial de corridas (quién, cuándo, cuánto liberó) con "Continuar" si una quedó a medias.
- **Inventario desde la base, no por prefijo** (`src/lib/storage-cleanup.ts`): parte de `InspectionMedia`/`Damage`/`RentalDocument`/`WhatsAppMedia`/firmas/actas y lo cruza con el listado real del bucket (`Storage.list()`, nuevo junto a `delete()`; R2 y disco local). Categorías y reglas puras en `storage-cleanup-rules.ts` (testeadas).
- **Reglas de seguridad de eliminar** (evidencia): solo alquileres **finalizados**, inspección con evidencia **completa**, **acta guardada** en el bucket y **más de 180 días** (`MIN_AGE_DAYS`); fotos de daños solo si el daño ya se **reparó** (y hace >180 días). **Firmas y actas NUNCA se eliminan** (ni son categorías de esa acción). **WhatsApp** (fotos/videos/audios/documentos) sin antigüedad mínima; el mensaje queda y el adjunto se muestra como "🗑 Adjunto eliminado" (`WhatsAppMedia.deletedAt`).
- **Respaldo obligatorio y verificado del lado del servidor**: eliminar exige haber descargado **todas las partes del mismo conjunto exacto de archivos** (`StorageExport.planHash`, `completedAt` solo si se leyeron todos los archivos de la parte). Además hay que escribir ELIMINAR. Nota honesta: "descargada" = el servidor terminó de enviar el stream, no que el navegador lo haya guardado.
- **Ejecución por tandas** (`storage-cleanup-run.ts`): el plan se congela en `StorageCleanupRun.plan` y `doneCount` es el cursor; cada tanda reclama su tramo con un update condicional (dos pestañas no procesan lo mismo) y una corrida cortada se retoma. Eliminar: 100 por tanda; comprimir: 8.
- **Lo eliminado se ve bien**: `DeletedFile` (clave, categoría, bytes) → `/api/media` devuelve un SVG "Archivo eliminado" en vez de un 404 roto (fotos de daños, documentos); las filas que referenciaban el archivo quedan intactas.
- **Compresión sin perder contenido** (`src/lib/file-compress.ts`, `sharp` + `pdf-lib`, nuevas dependencias directas): **fotos** → máx. 1600 px JPEG q72; **firmas** → PNG recomprimido sin pérdida visible (mismos píxeles y transparencia; el optimizador solo cambia el color RGB de píxeles 100% transparentes); **actas** → NO se regeneran (podrían cambiar de contenido: etiquetas, condiciones, daños de otros alquileres): se reabre el PDF y solo se **reducen las fotos JPEG embebidas** (validado con un PDF real de `@react-pdf/renderer`: 794 KB → 155 KB), verificando que el resultado reabra con las mismas páginas. Solo se reemplaza si baja ≥15%; ante cualquier falla el original queda igual. Comprimir solo toca lo de más de 30 días. Videos/audios no se comprimen (haría falta ffmpeg).
- **Las actas nuevas ya se generan comprimidas**: `renderActaBuffer` aplica `compressPdfImages` al final (acta guardada y adjunta al email más liviana; si falla o no hay ahorro, sale el PDF original).
- **Fuera de alcance**: archivos huérfanos (subidas de borradores nunca guardados), videos/audios, y `WhatsAppBotDocument`/foto de vehículo (no se tocan).

## v57 — Paleta de comandos (Ctrl/⌘ + K)

Buscador para saltar a cualquier sección sin recorrer la barra. Construida y probada en local (tsc/lint/644 tests en verde; verificado por navegador con Playwright en desktop y 375px, admin y empleado). Sin migración ni dependencias nuevas. **Sin desplegar todavía.**

- **Atajo y botones**: Ctrl/⌘ + K abre/cierra (listener global en `AppNav`); además hay una lupa en el header de desktop y de mobile (`CommandPaletteButton`). Flechas para moverse, Enter para ir, Esc para cerrar.
- **Catálogo** en `src/lib/command-palette.ts` (puro, testeado): destinos "Ir a" (barra principal + Perfil/Sincronización/GPS/Competencia), "Crear" (nueva reserva, vehículo, usuario, hoja de QR) y "Configuración" (cada sub-pantalla). Los de admin (`adminOnly`) no se ofrecen a un empleado — la guarda real sigue en cada página. **Si se agrega una pantalla nueva, sumarla a `COMMANDS`.**
- **Búsqueda**: sin tildes ni mayúsculas, con sinónimos (`keywords`: "plata" → Caja, "chakra" → Cuenta de WhatsApp); todos los términos tienen que matchear y el título pesa más que un sinónimo.
- **Alcance a propósito**: solo navegación a pantallas fijas. No busca reservas/clientes/vehículos puntuales (eso lo cubre el buscador del Home) ni abre pestañas internas de Caja (son estado de cliente, no URL).

## v86 — Selector de tema (Automático / Claro / Oscuro) en Perfil

El modo oscuro ya existía pero solo seguía al sistema (`prefers-color-scheme`). Ahora en **Perfil → Apariencia** (`theme-selector.tsx`) cada uno elige Automático / Claro / Oscuro. **Se guarda por dispositivo** (`localStorage` `andes-theme`, no en la base). tsc/lint/tests en verde; verificado con Playwright a 375px (los 3 modos, persistencia al recargar, y Automático siguiendo un cambio del sistema en vivo).

- **El tema efectivo es un atributo** `data-theme="light|dark"` en `<html>`, fijado antes del primer pintado por `THEME_INIT_SCRIPT` (`src/lib/theme.ts`, inline en `src/app/layout.tsx` — sin parpadeo; el CSP ya permitía `unsafe-inline`). En Automático escucha los cambios del sistema.
- `globals.css`: los bloques `@media (prefers-color-scheme: dark)` pasaron a `[data-theme="dark"]`, y la variante `dark:` de Tailwind se redefinió con `@custom-variant dark` sobre ese atributo — las clases `dark:` existentes funcionan sin tocarlas. **Si se agregan colores de modo oscuro nuevos, usar `[data-theme="dark"]`, no la media query.** Se sumó `color-scheme: dark` (inputs/scrollbars nativos oscuros).

## v94 — Reorganización de la navegación: GPS a Vehículos, Horarios/Accesos a Tareas, Competencia oculta

Pedido del dueño sobre el menú de cuenta, que se había ido llenando de ítems sueltos. tsc/lint/build/898 tests en verde; **verificado de punta a punta con Playwright real contra la base local** (admin y empleado, desktop 1280px y 375px): menú de cuenta sin los ítems movidos/ocultos, pestaña GPS dentro de Vehículos, pestañas Horarios/Accesos dentro de Tareas, resaltado de la barra principal correcto en cada caso, `/competitor-prices` sigue respondiendo por URL directa (solo se ocultó de la navegación), paleta de comandos actualizada.

- **GPS pasa a ser una pestaña más de `FleetTabs`** (`src/components/rooms/fleet-tabs.tsx`: Vehículos | Terceros | Permisos | **GPS** | Habitaciones), con `<FleetTabs active="gps" />` agregado en `src/app/(app)/gps/page.tsx`. Se saca del menú de cuenta.
- **Horarios y Accesos pasan a vivir dentro de Tareas**, mismo patrón: `TeamTabs` nuevo (`src/components/tasks/team-tabs.tsx`: Tareas | Horarios | Accesos), agregado en `/tasks`, `/horarios` y `/access`. Se sacan del menú de cuenta.
- **"Competencia" se oculta** del menú de cuenta y de la paleta de comandos — **no se bloquea la ruta**: `/competitor-prices` sigue respondiendo por URL directa a quien ya la tenía guardada, a propósito (es solo una cuestión de "no se logró dejarla bien todavía", no de restringir acceso). Si en algún momento hay que bloquearla de verdad, falta un guard en `src/app/(app)/competitor-prices/page.tsx`.
- **`menuItems`** (`src/components/app-nav.tsx`) queda reducido a Perfil, Sincronización y (admin) Configuración.
- **Fix real encontrado al verificar** (no estaba en el pedido, lo encontró el propio test E2E): la barra principal de **desktop** no resaltaba "Vehículos" al entrar a `/third-party-vehicles`, `/rooms` o `/permits` (ni iba a resaltar "Vehículos"/"Tareas" para GPS/Horarios/Accesos) — `NavLink` (usado solo por `mainItems` en desktop) calculaba su propio estado activo con `usePathname()` en vez de usar la `isActive` compartida que ya usaban el menú de cuenta y **mobile** (`MobileNav` sí la usaba, por eso ahí nunca se notó). `NavLink` pasa a recibir `active` como prop desde `DesktopNav` (misma `isActive` de siempre, con `/third-party-vehicles`/`/permits`/`/gps`/`/rooms` agrupados bajo `/vehicles` y `/horarios`/`/access` bajo `/tasks`) — una sola fuente de verdad para los tres lugares (dropdown, mobile, barra de desktop) en vez de dos lógicas paralelas.
- Sin migración, sin cambios de datos.

## v120 — Configuración → Correos: quién recibe qué, destinatarios del informe mensual y envío de actas

Pedido del dueño. tsc/lint/build/1071 tests en verde (+6 en `monthly-report-recipients.test.ts`); verificado con Playwright a 375px y 1280px contra la base local (destinatarios en vivo, vista previa, guardado de roles/textos/actas, y que guardar "Condiciones y checklist" ya no toca el envío de actas; datos de prueba borrados). Migración `add_monthly_report_recipients` **aplicada solo en local, sin desplegar todavía**.

- **Página rediseñada** (`/settings/emails`): arriba un resumen **"Quién recibe qué"** (actas, informe mensual, resumen diario, contrato de cesión) con lo guardado; después Casillas, Actas al cliente, Informe mensual y el texto del correo de las actas, con un solo "Guardar cambios" fijo abajo.
- **Casilla de administración en solo lectura**: muestra `ADMIN_EMAIL` (o un aviso rojo si falta) y qué recibe. Se sigue cambiando solo en Railway.
- **Envío de actas al cliente** se movió acá desde "Condiciones y checklist" (ahí queda un link). Los campos siguen en `ConditionSettings.sendHandoverActa/sendReturnActa` y los cambios siguen en su historial; `saveConditions` ya no los escribe (sin las casillas en ese form, los habría apagado).
- **Destinatarios del informe mensual** (`EmailSettings.monthlyReportRoles` UserRole[] default `[observador]` + `monthlyReportToOwner` default true): casillas por rol (Empleado/Administrador/Finanzas/Socio) + Propietario, con la lista real de destinatarios recalculada en vivo. **El informe ya no va a `ADMIN_EMAIL`.** Lógica pura en `src/lib/email/monthly-report-recipients.ts`; lectura en `getMonthlyReportRecipients` (`src/lib/email/settings.ts`). Quien no ve las cuentas "Solo Finanzas" recibe un informe calculado sin ellas (`getReports(period, false)`), así que con destinatarios de los dos tipos se generan dos informes (dos llamadas a Claude). Sin destinatarios, el botón de Reportes avisa. El informe ahora usa el remitente de Configuración (`resolveFromAddress`), como las actas.
- **Texto del correo**: pestañas Español/Inglés (las dos montadas, para que se guarden ambas), bloques Entrega/Devolución/Partes comunes y **vista previa en vivo** (`EmailTextsEditor`).

## v233 — Configuración → Consumo de IA: tokens y costo estimado por mes y por herramienta

Pedido del dueño. Antes el consumo solo se veía en el Playground (v171) y no se guardaba.
- **Registro**: tabla `llm_usage` (migración `20261217120000_llm_usage`), una fila por uso con modelo, llamadas, tokens (entrada, caché leída/escrita, salida) y `costUsd` calculado al guardar con `MODEL_PRICES` (`src/lib/llm-usage/pricing.ts`, precios de lista de diciembre 2026; un modelo sin precio queda en null y se marca con *). `recordLlmUsage`/`recordMessageUsage` (`src/lib/llm-usage/record.ts`) nunca tiran.
- **Qué se mide** (`LLM_FEATURES`): bot de WhatsApp, borrador con IA, Probar, etiquetas de WhatsApp, lectura de comprobantes, documentos del bot, analizador de precios y resumen del informe mensual. `generateBotReply` recibe `recordUsage` del llamador (sigue sin tocar Prisma) y registra en un `finally`, así también cuenta una negativa del modelo.
- **Pantalla** `/settings/ai-usage` (Configuración, paleta y link desde Bot de WhatsApp): mes con flechas, totales, por herramienta (con barra de participación), por modelo e historial por mes. Solo admin.
- No hay historial anterior a este deploy. Es una estimación: la factura real está en la consola de Anthropic.
- Verificado: tsc, lint, tests (+12: `llm-usage/__tests__/pricing.test.ts` y registro en `reply.test.ts`), Playwright a 375px contra la base local con datos de prueba (borrados después).
- **Desplegado** en Railway el 17/12/2026 (migración aplicada en el Pre-Deploy).

## v234 — Configuración reordenada: secciones, íconos y «‹ Configuración» arriba en cada pantalla

Pedido del dueño (primera tanda de la propuesta; quedan para después los estados y avisos de pendientes en cada fila y el modo de dos paneles en computadora).
- **Una sola lista** `SETTINGS_SECTIONS` (`src/lib/settings-catalog.ts`) alimenta la página `/settings` y la paleta de comandos: mismos nombres en los dos lados. Secciones: Alquileres, Dinero, Contratos y condiciones, Comunicación (con el **Bot de WhatsApp** visible, antes estaba adentro de WhatsApp), Equipo y accesos, Uso y costos.
- Filas más compactas con ícono (`components/settings/settings-icon.tsx`) y descripción de una línea. Renombres: «Contrato» → «Contrato de alquiler», «WhatsApp» → «Cuenta de WhatsApp».
- **«‹ Configuración» arriba del título** en todas las pantallas (`SettingsBackLink`; Limpiar archivos vuelve a Nube) y se sacaron los botones «Volver» (los de abajo, los de arriba a la derecha y los de la fila de Guardar de contratos y correos).
- Verificado: tsc, lint, tests (+2 en `settings-catalog.test.ts`), Playwright a 375px y 1280px (sin desborde ni errores; links de volver probados). Sin migración.
- **Desplegado** en Railway el 17/12/2026.

## v235 — Configuración: estado de cada pantalla y avisos de lo que falta configurar

Pedido del dueño (segunda tanda; queda el modo de dos paneles en computadora).
- **Estado a la derecha de cada fila**: ítems del checklist, medios de pago activos, categorías, versión de cada contrato («Texto original» si nunca se cambió), correos «Listos», WhatsApp «Conectada», bot «Encendido · modelo» / «Apagado», usuarios activos, tokens activos, costo de IA del mes y espacio en R2 (o tamaño de la base si no hay R2). En ámbar con ⚠ si algo falta.
- **Recuadro «Falta configurar»** arriba, solo si hay algo, con link a la pantalla. Decisión: solo cuenta lo que hace que algo no funcione: sin `RESEND_API_KEY`, sin remitente, sin `ADMIN_EMAIL`, WhatsApp sin conectar o sin secreto del webhook, sin `ANTHROPIC_API_KEY`, cuentas propias activas (sin efectivo ni Bitcoin) sin CBU/alias (no se compara el destinatario de los comprobantes) y bot sin % de seña. El de la seña abre el bot en la pestaña Etiquetas (`?tab=`, nuevo en `BotSettingsTabs`).
- Lógica pura y testeada en `buildSettingsOverview` (`src/lib/settings-overview.ts`); consultas en `getSettingsOverview` (`settings-overview-server.ts`), cada una por separado: si una falla, esa fila queda sin estado y no inventa un aviso. El tamaño de R2 se cachea una hora (`unstable_cache`).
- Verificado: tsc, lint, tests (+6 en `settings-overview.test.ts`), Playwright a 375px y 1280px contra la base local (sin desborde ni errores, link a Etiquetas probado; usuario de prueba borrado). Sin migración.
- **Desplegado** en Railway el 17/12/2026.

## v236 — Configuración en dos paneles en computadora

Pedido del dueño (tercera tanda de la propuesta, con esto quedó completa).
- Desde `lg` (1024px), dentro de cada pantalla de Configuración y de Usuarios: el menú fijo a la izquierda con las secciones de `SETTINGS_SECTIONS` y la pantalla actual marcada (`activeSettingsHref`: la de ruta más larga que la contiene, así Limpiar archivos marca Nube y el bot no marca Cuenta de WhatsApp). `SettingsShell` en los `layout.tsx` de `/settings` y `/users`.
- En `/settings` no hay menú lateral: esa página ya es el menú, con estados y avisos. En el celular no cambia nada.
- Con el menú al lado, el «‹ Configuración» de arriba se esconde en computadora (`lg:hidden` en `SettingsBackLink` cuando vuelve a `/settings`; «‹ Nube» se sigue viendo) y las pantallas se alinean a la izquierda en vez de centrarse.
- Verificado: tsc, lint, build, tests (+2 en `settings-catalog.test.ts`), Playwright a 1280, 1024 y 375px (sin desborde ni errores, navegación desde el menú lateral probada; usuario de prueba borrado). Sin migración.
- **Desplegado** en Railway el 17/12/2026.

## v239 — Aviso de cuentas sin CBU/alias: cuáles son y cómo excluirlas

Pedido del dueño: el aviso «2 cuentas propias no tienen CBU/CVU ni alias» no decía cuáles, y algunas no lo necesitan (del exterior, Stripe…).
- El aviso de Configuración nombra las cuentas («Sin CBU/CVU ni alias: Otro» / «N cuentas…: A, B, C, D y 2 más») y el estado de Medios de pago dice «N sin CBU/alias».
- En Medios de pago, una cuenta propia activa sin referencia (ni efectivo ni Bitcoin) lleva el badge ámbar «Sin CBU/alias». Al editarla, la casilla nueva **«No usa CBU/CVU ni alias»** (`PaymentMethod.noBankReference`, solo para cuentas propias) la saca del aviso. La lectura de comprobantes no cambia.
- Migración `20261217160000_payment_method_no_bank_reference` (columna con default false, sin tocar datos).
- Verificado: tsc, lint, build, tests (+2 en `settings-overview.test.ts`), Playwright a 375px contra la base local: aviso con el nombre, badge, casilla guardada y aviso en 0 (usuario de prueba borrado, dato restaurado).
- **Desplegado** en Railway el 17/12/2026 (migración aplicada en el Pre-Deploy).

## v260 — Clave de la API de Anthropic editable desde Consumo de IA

Pedido del dueño: cambiar la clave de Claude desde Configuración en vez de tocar Railway y redeployar.
- **Tabla nueva** `llm_settings` (singleton id=1, migración `20261223120000_llm_settings`): `apiKeyEnc` cifrada con AES-256-GCM (`ENCRYPTION_KEY`, igual que el token de WhatsApp), `apiKeyLast4` y quién la cargó (`updatedByName` congelado).
- **Un solo punto de lectura**: `src/lib/llm-key.ts`. Manda la clave de Configuración; sin ella (o si no se puede descifrar) usa `ANTHROPIC_API_KEY` de Railway, que queda como respaldo. Caché de 1 minuto en memoria, que se borra al guardar o quitar. `env.llm`/`env.hasLlm` se sacaron: `client()` de `competitor-prices/llm.ts` ahora es async y `hasLlmKey()` reemplaza a `env.hasLlm` en los 8 lugares.
- **Pantalla**: tarjeta «Clave de la API» arriba de `/settings/ai-usage`, **solo para el propietario** (con «Ver como…» tampoco aparece). Muestra el origen y el final de la clave. «Cargar/Reemplazar clave» la prueba contra Anthropic (`models.list`, sin consumo de tokens) antes de guardarla. «Quitar» vuelve a la de Railway y avisa si no hay de respaldo.
- Los avisos de «falta la clave» (resumen de Configuración, informe mensual) apuntan a Consumo de IA; la fila de Consumo de IA muestra «Sin clave» si no hay ninguna.
- Verificado: tsc, lint, build, tests (+5 en `llm-key.test.ts`). Playwright a 375px contra la base local con un propietario de prueba: formato inválido, rechazo real de Anthropic con una clave inventada (el campo conserva lo tipeado), estado con clave guardada, quitar con confirmación y tarjeta oculta en «Ver como admin». Usuario y datos de prueba borrados. No se probó guardar una clave válida (no hay una en local).
- **Desplegado** en Railway el 21/12/2026 (migración aplicada en el Pre-Deploy). Falta que el dueño cargue su clave y confirme que la IA sigue andando.

## v262 — Paleta de comandos: buscar por N° de reserva

Pedido del dueño: que Ctrl/⌘ + K también encuentre una reserva por su número.
- Si lo tipeado es un N° («1234», «#1234», «reserva 1234», «orden 1234», «n° 1234»; `parseBookingNumber` en `src/lib/command-palette.ts`), la paleta consulta `GET /api/rentals/lookup?n=` (ruta y no Server Action: se llama mientras se tipea) con 200 ms de respiro y muestra arriba «Reserva #N · Cliente» con auto, fechas y estado. Enter lleva a la reserva.
- El N° es el de la orden de VikRentCar: `wpBookingId` o, en una manual publicada en la web, `webHold.wpOrderId` (mismo criterio que la lista de Alquileres, v246). Lo ven todos los usuarios logueados, como la lista.
- Mensajes «Buscando la reserva #N…» y «No hay una reserva #N.»; en el celular se oculta la etiqueta del grupo en esas filas para que entre el nombre.
- Verificado: tsc, lint, tests (+3 en `command-palette.test.ts`), Playwright a 375px contra la base local con una reserva y un usuario de prueba (encontrar con «#N» y «reserva N», N inexistente, Enter navega). Datos de prueba borrados.
- **Desplegado** en Railway el 21/12/2026 (sin migraciones). Falta probarlo en producción con un N° real de la web.

## v263 — Paleta de comandos: buscar reservas por nombre del cliente

Pedido del dueño: que la paleta también encuentre reservas por el nombre del cliente.
- Desde 3 letras, lo que no es un N° busca en `clientName` sin mayúsculas ni tildes (`andes_search_fold`, la función del buscador de WhatsApp, v250) y con cada palabra en cualquier orden («nunez zoe» encuentra a Zoé Ñúñez). `parseRentalLookup` en `src/lib/command-palette.ts`; la misma ruta `GET /api/rentals/lookup?q=` resuelve número o nombre.
- Hasta 6 reservas, **debajo** de las secciones (un N° sigue yendo arriba): en curso, próximas (la más cercana primero) y después pasadas o canceladas (`orderLookupRentals`). Las manuales sin orden en la web dicen «Reserva · Cliente».
- Mientras llega la respuesta quedan las anteriores que siguen coincidiendo, así la lista no parpadea al tipear.
- Verificado: tsc, lint, tests (+5 en `command-palette.test.ts`), Playwright a 375px contra la base local con 3 reservas de prueba (tildes y ñ, orden, manual sin N°, «caja» sigue mostrando solo la sección, N° y Enter). Datos de prueba borrados.
- **Desplegado** en Railway el 21/12/2026 (sin migraciones: `andes_search_fold` ya existe desde v250). Falta probarlo en producción con clientes reales.

## v265 — Paleta de comandos: buscar chats de WhatsApp por teléfono

Pedido del dueño: pegar un número de WhatsApp en la paleta y llegar a la conversación.
- Con las reglas del buscador de la bandeja (`phoneQuery`, v250): por dígitos o por los últimos 7, así «+54 9 261 555-1234», «0261 15 555 1234» y «2615551234» encuentran `+5492615551234`. Desde 6 dígitos. Muestra nombre del cliente y número, estado del chat (o «Cerrada») y fecha del último mensaje; Enter abre `/whatsapp/[id]`.
- Solo dígitos es ambiguo: si además es un N° de orden posible busca las dos cosas (la reserva arriba, después los chats). Con «+», espacios o guiones es solo teléfono. `parsePaletteLookup` en `src/lib/command-palette.ts` decide qué buscar.
- La ruta pasó de `/api/rentals/lookup` a **`/api/palette-search`** y devuelve `{ rentals, chats }`: una pestaña con el JS anterior recibe 404 y no muestra resultados, en vez de romperse con la forma nueva.
- Verificado: tsc, lint, tests (22 en `command-palette.test.ts`), Playwright a 375px contra la base local con un chat, un cliente y una reserva de prueba (tres formatos de número, N° ambiguo, número inexistente, Enter abre el chat). Datos de prueba borrados.
- **Desplegado** en Railway el 21/12/2026 (sin migraciones). Falta probarlo en producción pegando un número real.

## v266 — Paleta de comandos: reservas por teléfono del cliente

Pedido del dueño: al pegar un teléfono, además de los chats (v265), que aparezcan las reservas de ese cliente.
- Busca en `Rental.clientPhone` (texto libre) con las mismas reglas que los chats: los dígitos o los últimos 7, así «+54 261 555 0100» (sin el 9 de WhatsApp) o «0261 15 555-0100» se encuentran pegando `+5492615550100`.
- Orden en la paleta: la reserva con ese N° (si lo es), los chats y después las reservas por teléfono (en curso, próximas y pasadas, como por nombre; hasta 6). La que ya salió por N° no se repite.
- `/api/palette-search` suma `phoneRentals` a la respuesta (aditivo: una pestaña con el JS de v265 lo ignora).
- Verificado: tsc, lint, tests, Playwright a 375px contra la base local con un chat y 4 reservas de prueba (tres formatos de teléfono guardado, otro cliente excluido, N° que es también teléfono sin repetir, número inexistente, click a la reserva). Datos de prueba borrados.
- **Desplegado** en Railway el 21/12/2026 (sin migraciones). Falta probarlo en producción pegando un número real.

## v284 — Ayuda con `?` en vez de texto fijo

Pedido del dueño: menos ruido visual; las explicaciones van en un `?` y no en párrafos fijos.
- Componente nuevo `HelpTip` (`src/components/ui/help-tip.tsx`): popover nativo (`popover="auto"`), se cierra al tocar afuera, con Escape o al hacer scroll, y se acomoda dentro de la pantalla a 375px. `SectionHeading` y `SubsectionTitle` aceptan `help`. Con `trigger` sirve de botón con popover (la «Leyenda» del Calendario).
- Reportes: los párrafos de cada sección (Caja, Ocupación, Extras, Reservas, Por vehículo, definiciones de WhatsApp) van al `?`; sin subtítulos obvios; Rendimientos/Pérdidas/Sobrantes con el borde neutro de las KPI (solo el número con color). El aviso de USD sin convertir sigue visible.
- Tarifas y Precios en USD (intro, regla de alquiler largo, dólar de precios, dólar de la web y su aviso, publicar), Home sin subtítulo, Calendario con la leyenda en un botón en la fila de navegación, modal «Pagos y precio» con ayudas de una frase.
- Cuentas corrientes: `?` con qué es «Le debemos/A favor», + Deuda, + Pago y Compensar (variante de asociados) arriba de la lista y en el título de cada cuenta (`third-party-help.tsx`).
- Intros pasadas a `?`: Cheques, Descuento en efectivo, Pedidos de cambio, Competencia (cómo leer la tabla) y Competidores, Accesos, Terceros, Contrato, Medios de pago, Acceso para agentes, Sync, Fondos, Bot (estados y políticas). Avisos, estados vacíos y zonas de borrado quedan visibles.
- Verificado: tsc, lint, tests, Playwright a 375px y desktop contra la base local (Reportes, Calendario, Tarifas, ficha de un proveedor de prueba, ya borrado).
- **Desplegado** en Railway el 25/12/2026 (sin migraciones). Falta mirarlo en un celular real.

## v285 — Menos texto en la entrega y en el resto de la app

Pedido del dueño: seguir la v284 en la entrega/devolución y en otras pantallas.
- Wizard: «Documentos del cliente» y «Conductores adicionales» con `?` (el aviso de respaldo interno sale de la pantalla); sin la línea de franquicia reducida (ya la dice el botón); «Contrato en dólares», «Volvió el auto», «Liquidación» y el cierre del resumen con `?`; avisos de garantías, VikRentCar, fotos que no subieron y sin señal recortados a una frase. Los avisos que piden revisar montos siguen visibles.
- Check-in de Habitaciones: fotos del documento y cobros con `?`.
- Sin subtítulos obvios en Configuración, Calendario (config.), Tareas, Caja, Perfil, Competencia y Categorías. Intros a `?` en Correos, Nube, Consumo de IA, Cuenta de WhatsApp, Categorías de gasto, Condiciones y checklist, contratos de cesión y de habitaciones, Sync, Multas, GPS, Alertas, Panorama y Cargar precios.
- Frase corta + `?` en Caja fuerte, dólar de referencia, rendimientos, garantías, comisión del medio de pago, contrato con el dueño, informe mensual, «Esperando cliente» de WhatsApp y el bot (horario, bloqueo del link, probar, ejemplos, documentos).
- Verificado: tsc, lint, tests, build, Playwright a 375px de la entrega contra la base local.
- **Desplegado** en Railway el 26/12/2026 (sin migraciones). Falta probar la entrega en un celular real.

## v287 — Micro-interacciones: feedback al tocar, errores que se señalan

Pedido del dueño, a partir de una lista de 25 micro-interacciones: primer paquete de bajo riesgo, en componentes compartidos (descartados los efectos decorativos).
- Cifras de ancho fijo en toda la app (`font-variant-numeric: tabular-nums` en `body`).
- «Siguiente» del wizard con algo sin completar: `stepIssue` (`wizard/logic.ts`) dice además qué campo falla (`data-wizard-field` o `id`); el wizard lleva la pantalla hasta ahí, lo sacude, lo marca con un anillo y vibra en Android (`flagAttention`, `src/lib/client/attention.ts`). `validateStep` sigue igual. `FormError` se sacude al aparecer, en toda la app.
- Confirmación visible: tilde que se dibuja (`CheckIcon draw`) en «Guardado», «Entrega/Devolución registrada», «Ingreso agregado», checklist completo y tarea recién hecha (con pulso `andes-pop`); los botones se achican un poco al tocarlos.
- `TabBar` con pastilla deslizante. Sin `window.confirm`: descartar un movimiento de Caja pide confirmar en una franja dentro del modal y revocar un token, en la misma fila.
- De paso: el botón OK/Falla del checklist ya no se corta a 375px en ítems largos.
- Todo se apaga con «reducir movimiento». Verificado: tsc, lint, tests (test nuevo de `stepIssue`), build, Playwright a 375px de la entrega y de Caja contra la base local.

## v289 — Micro-interacciones, segunda tanda: optimista, mantener apretado, filas que se cierran, subida a la vista

Segunda tanda de la lista de 25 (ver v287), elegida por el dueño.
- **Al instante (`useOptimistic`):** en WhatsApp, leído/no leído (el atajo de cada fila va en su propia transición y ya no traba las demás), fijar, «Bot a cargo» y «Marcar respondido» (pasa a «✓ Respondido»); verificar/quitar la verificación de una reserva. Si el servidor falla, vuelve solo y muestra el error. Nunca en plata ni evidencia. El panel de etiquetas ya lo era.
- **Mantener apretado para quitar (`HoldToDelete`):** fotos, documentos, foto de licencia, daños, conductores adicionales y las marcas del croquis (antes un toque cerca de una marca la borraba con su descripción). Un toque corto muestra «Mantené apretado»; con teclado borra directo.
- **Filas que se cierran suave (`RowTransition` + `markRowRemoval`, con `ViewTransition` de React):** la fila borrada se desvanece y las de abajo suben. Lo marca `ConfirmDeleteCard` (Caja, traspasos, fondos, caja fuerte, garantías, permisos, accesos, calendarios de habitaciones, plantillas) y la tarea completada al salir de la lista. Solo anima en transiciones con ese tipo: navegar o refrescar no mueven nada. Sin soporte del navegador, borra igual sin animar.
- **Chip de subida en el wizard (`UploadChip`, `evidenceProgress`):** al lado de «Paso N de M»: «Subiendo 2 de 5», «3 esperando señal», «1 foto no subió» o «✓ 5 subidas».
- Verificado: tsc, lint, tests (nuevo: `evidenceProgress`), build, Playwright a 375px contra la base local (mantener apretado en foto y croquis, chip, verificación optimista, borrado en Caja con la transición `row-removal`). WhatsApp sin chats en la base local: verificado por tipos y lectura del código.

## v290 — Pantallas a 375 px tras la prueba de la v287 en producción

Un agente probó la v287 en producción a 375 px. Varias fallas de la entrega (sin sacudida, «Completo ✓» en texto plano, pestañas sin pastilla) eran de una pantalla abierta antes del deploy: el CSS de producción sí tiene los `@keyframes` y la entrega no se recarga sola con el deploy (Caja sí, por `AutoRefresh`). Lo que era real:
- Caja, totales «Ingresos / Egresos / Neto»: en el celular, una fila por total (antes 3 columnas cortaban «$ 2.227.28…»).
- Caja, pestañas: con «Pendientes 99+» no entraban y cortaban «Saldos»; bajo 400 px, letra y espacios un poco más chicos.
- Entrega, nivel de nafta: 9 botones de 44 px fijos daban 428 px y siempre scrolleaba; ahora se reparten el ancho (mínimo 32 px, 44 px de alto).
- Reportes «Por vehículo»: la columna Vehículo queda fija al scrollear de costado.
- Verificado: tsc, lint, tests y Playwright a 375 px contra la base local (pestañas con «99+» inyectado, totales de $ 2.227.280,50, nafta sin scroll, columna fija).

## v291 — Filas resaltadas al pasar el mouse

Pedido del dueño. Solo con mouse (`@media (hover: hover)`), nunca en el celular.
- Toda tabla de la app: regla global en `globals.css` (`--row-hover`, gris sólido, claro y oscuro), en `@layer base` para que las celdas con color propio (grillas de Tarifas, horarios) lo conserven; la columna fija de cada fila toma el mismo color. Excluir una tabla: `data-no-row-hover`.
- Caja → lista de movimientos y Tareas: la fila entera resalta (antes solo el círculo de completar), mismo gris que la bandeja de WhatsApp.
- Verificado: tsc, lint, Playwright en escritorio contra la base local (Reportes y Tarifas, con su columna fija, en claro y oscuro). Caja y Tareas sin filas en la base local: misma clase que la bandeja de WhatsApp.

## v300 — Más textos fijos al `?`

Pedido del dueño (sigue v284/v285 y v299): los párrafos de más de una frase que quedaban debajo de un título pasan al `help` del título.
- Configuración → Calendario (orden de los autos), General (condiciones, alquiler largo, alertas de service) y Correos (actas al cliente, informe mensual, texto del correo); Horarios (editar semana); ficha de la habitación (nueva reserva manual).
- Las descripciones de una frase quedan a la vista, según la regla de `ui.md`.
- Verificado: tsc, lint, build, 2187 tests y Playwright a 375 px contra la base local (las cinco pantallas, cada `?` abierto y entero en pantalla). Sin migración.

## v301 — Menos pedidos de fondo (precargas y agentes)

- **Precargas:** eran unos 138.000 de los 376.000 pedidos del 22 al 28/12/2026. Next precarga cada link a la vista, y cada refresco automático las repite. En el Calendario y la bandeja, las filas usan `IntentLink` (`src/components/ui/intent-link.tsx`), que precarga recién cuando el mouse o el dedo va al link.
- **Solo en esas dos pantallas, a propósito:** en Vehículos, con red lenta, la respuesta al toque empeoraba de 37 a 268 ms. Donde no hay refresco seguido la precarga pasa una sola vez y conviene dejarla.
- **Agentes:** un cliente MCP busca un inicio de sesión OAuth en `/.well-known/…` y `/api/mcp/.well-known/…`. Eran ~16.400 pedidos que terminaban en otros tantos a la pantalla de login. Ahora reciben un 404 de 21 bytes (`noOAuthResponse`, `src/lib/api/no-oauth.ts`), fuera del proxy de sesión. Andes sigue sin OAuth: se entra con token.
- **No lo arregla el código:** además hay ~2.300 rechazos (401) por «Token inválido o revocado»: algún agente usa un token viejo. Ver `docs/pendientes.md`.
- Sin migración. **Verificado** en local con dos builds de producción (antes y después), a 375 px: Calendario de 46 a 0 precargas de fichas en 36 s, bandeja de 32 a 4 (las 4 son el link a Métricas); abrir una reserva o un chat tarda lo mismo; en escritorio precarga al pasar el mouse. MCP con token válido, inválido y sin token responde igual que antes, y el resto de la app sigue pidiendo login. tsc, lint y 2187 tests en verde.
- Se despliega el 28/12/2026 con su commit. Falta comparar en Railway los pedidos a `/login`, `/.well-known/*` y `/rentals/*`.

## v303 — Configuración y Nube abren sin esperar a R2

- **Problema:** para mostrar cuánto ocupan los archivos se recorre todo el bucket de R2. El dato se guarda 1 h, pero se pierde en cada deploy: la primera entrada a `/settings` tardó entre 5,6 y 58 s en producción (28/12/2026). Nube lo recorre siempre.
- **Cambio:** ese dato va aparte, en un `<Suspense>`. En Configuración la fila «Nube» dice «Calculando…» (`getCloudStatus`, texto en `buildCloudStatus`); en Nube, la sección Archivos muestra «Recorriendo los archivos…». El resto de la pantalla aparece enseguida.
- El recorrido tarda lo mismo que antes: solo dejó de frenar la pantalla. En los registros de Railway el pedido puede seguir figurando largo, porque se cierra cuando llega el dato.
- Si R2 falla, igual que antes: la fila queda sin estado y Nube avisa que no se pudo consultar.
- Sin migración. **Verificado** en local con dos builds de producción y un R2 simulado de 5 s, a 375 px: Configuración se ve a los 73 ms (antes 5,4 s) y Nube a los 175 ms (antes 5,5 s); mismo contenido final, también con R2 caído y con el dato ya guardado. tsc, lint y 2189 tests en verde. **Sin probar** contra el R2 real. **Desplegado** el 29/12/2026 (`339a448`); falta medir `/settings` en Railway.
- La misma versión aligera el aviso de sonido: ver [whatsapp](whatsapp.md).
