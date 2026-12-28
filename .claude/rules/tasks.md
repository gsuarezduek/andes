---
paths:
  - "src/app/*/tasks/**"
  - "src/components/tasks/**"
  - "src/components/home/**"
  - "src/lib/task*"
  - "src/lib/agenda*"
  - "src/lib/check-alerts*"
  - "src/lib/dashboard.ts"
  - "src/lib/daily-summary.ts"
  - "src/lib/rental-detail-queries.ts"
  - "src/lib/api/tools/**"
---

# Tareas

- **Tareas abiertas** (v227): pendiente, en proceso y bloqueada cuentan igual. Toda consulta o control nuevo de "tarea sin hacer" usa `OPEN_TASK_WHERE` / `isOpenTaskStatus` (`src/lib/task-status.ts`), nunca `status: "pending"`. Terminar va siempre por `completeTaskTx` (guarda el estado previo y deja la línea en el hilo).
