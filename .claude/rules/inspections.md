---
paths:
  - "src/components/inspection/**"
  - "src/app/*/rentals/*/handover/**"
  - "src/app/*/rentals/*/return/**"
  - "src/app/sign/**"
  - "src/app/api/sign/**"
  - "src/app/api/acta/**"
  - "src/lib/acta/**"
  - "src/lib/i18n/**"
  - "src/lib/inspection-*"
  - "src/lib/comparison.ts"
  - "src/lib/settlement.ts"
  - "src/lib/km-check.ts"
  - "src/lib/contract-*"
  - "src/lib/owner-contract*"
  - "src/components/owner-contract/**"
  - "src/components/vehicle/**"
  - "src/app/*/vehicles/**"
  - "src/lib/vehicle-detail-queries.ts"
  - "src/lib/reports*"
  - "src/app/*/settings/contract/**"
  - "src/app/*/settings/owner-contract/**"
---

# Entrega, devolución, acta y firma

- **Textos firmados:** el diccionario `legal` (`src/lib/i18n/dictionaries.ts`) y `ORIGINAL_OWNER_CONTRACT_TEXT` no se editan más (los firmaron inspecciones y contratos viejos). Las condiciones nuevas se cargan como versión desde Configuración → Contrato.
- **Km de una inspección** (v259): un km mal cargado se corrige con `InspectionKmCorrection`, nunca editando la inspección. Todo cálculo nuevo de km (recorridos, gráficos, comparaciones) trae `kmCorrections: KM_CORRECTION_SELECT` y usa `effectiveKm` (`src/lib/inspection-km.ts`).
- **La nafta faltante se cobra** (decisión del dueño, 28/12/2026): el importe lo carga a mano el empleado en la Liquidación de la devolución (`fuelCharge`, arranca en 0); el sistema solo calcula cuánto falta.
