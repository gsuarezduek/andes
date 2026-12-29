---
paths:
  - "src/**/*.tsx"
  - "src/app/globals.css"
  - "src/lib/command-palette.ts"
  - "src/lib/settings-*"
---

# Interfaz (toda pantalla o componente)

- Una pantalla nueva se suma a `COMMANDS` (`src/lib/command-palette.ts`) y, si vive dentro de un área, a `isActive` (`src/components/app-nav.tsx`). Una de Configuración va en `SETTINGS_SECTIONS` (`src/lib/settings-catalog.ts`, de ahí salen la página y la paleta) y arriba del título lleva `SettingsBackLink` (v234); su estado y sus avisos de «falta configurar» van en `buildSettingsOverview` (`src/lib/settings-overview.ts`, v235).
- **Explicar con `?`, no con texto fijo** (v284, pedido del dueño): un párrafo que explica qué es algo va en `HelpTip` (`src/components/ui/help-tip.tsx`) o en el `help` de `SectionHeading`/`SubsectionTitle`; debajo de un título o campo, como mucho una frase. Avisos y alertas siguen visibles.
- **Feedback** (v287): nunca `window.confirm` (en el celular se acepta sin querer): confirmar en el lugar (`ConfirmDeleteCard` o una franja). Una confirmación de éxito lleva `CheckIcon draw`; un campo obligatorio que falta se señala con `flagAttention` (`src/lib/client/attention.ts`). Animaciones nuevas con `motion-safe:` o dentro del bloque de «reducir movimiento» de `globals.css`. Una lista nueva con borrado envuelve cada fila en `RowTransition` y el borrado llama a `markRowRemoval` (`ConfirmDeleteCard` ya lo hace, v289); quitar evidencia en el wizard va con `HoldToDelete`.
- Reusar `src/components/ui` (`fields.tsx`, `Modal`, `TabBar`, `Badge`…). Modales siempre con `<Modal>`. Fechas tipeables en el celular con `DateField`, no `<input type="date">`.
- **Pantallas con `AutoRefresh`:** después de un deploy, el refresco recarga la página entera y borra lo que no esté guardado. Un cuadro donde se escribe algo largo marca `data-hold-refresh` (`HOLD_REFRESH_ATTR`) mientras tiene texto y guarda el borrador con `src/lib/client/local-draft.ts`; la página le pasa `buildId={getBuildId()}` al `AutoRefresh` (v218, v219).
- **Listas de fichas en una pantalla con `AutoRefresh` seguido** (15 a 30 s): las filas usan `IntentLink` (`src/components/ui/intent-link.tsx`, v301), no `<Link>`, que se vuelve a precargar entero en cada refresco. Sin refresco, `<Link>` común: responde al instante con mala señal.
- **Un dato lento de afuera** (recorrer R2, una API externa) no frena la pantalla: va en un componente async propio dentro de `<Suspense>`, con un texto de espera (v303, ver `CloudStatus` en `settings/page.tsx`).
- **Una foto en un cuadradito** usa `thumbUrl`, y el link para abrirla, `mediaUrl` (`src/lib/media-url.ts`, v305): nunca la foto entera como miniatura.
- Modo oscuro con `[data-theme="dark"]` / variante `dark:`, nunca `@media (prefers-color-scheme)`.
- `<form action>` resetea los campos no controlados al terminar: formularios cuyo valor tiene que sobrevivir, controlados; filas editables inline con `key` compuesta por los campos editables.
- Nada de `setState` dentro de `useEffect` (lint `react-hooks/set-state-in-effect`): resolverlo en el evento que lo dispara.
