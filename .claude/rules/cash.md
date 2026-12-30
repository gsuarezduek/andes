---
paths:
  - "src/app/*/caja/**"
  - "src/app/api/caja/**"
  - "src/components/cash/**"
  - "src/lib/cash*"
  - "src/lib/account-*"
  - "src/lib/balance-history.ts"
  - "src/lib/deferred-check*"
  - "src/lib/fund-yield.ts"
  - "src/lib/investment-funds*"
  - "src/lib/guarantee-*"
  - "src/lib/safe.ts"
  - "src/lib/commissions*"
  - "src/lib/associates.ts"
  - "src/lib/third-party-accounts.ts"
  - "src/lib/reports*"
  - "src/app/*/reports/**"
  - "src/components/reports/**"
  - "src/lib/api/tools/**"
---

# Caja y saldos

- **Saldo de una cuenta propia** = movimientos + traspasos + ajuste manual + **ajustes de arqueo vigentes + rendimientos de fondos** (los dos vienen de `getAdjustmentEvents`, `src/lib/cash-count-adjustments.ts`). Un cálculo nuevo de saldo o de su evolución los suma; Reportes los incluye en el Neto, no en Ingresos/Egresos (v157, v159). El saldo deja afuera el ingreso de lo retenido de una garantía (`BALANCE_MOVEMENT_WHERE`, `src/lib/guarantee-balance.ts`): ya está en toma − devolución (v199). Un cheque diferido (v205) mueve el saldo en su `debitDate`, no en `createdAt`: un cálculo nuevo de saldo filtra con `debitedWhere(now)` y fecha cada movimiento con `balanceDate` (`src/lib/deferred-check.ts`); Reportes y Movimientos siguen con `createdAt` (emisión).
- **`/caja` consulta todo a la vez** (v302): un dato nuevo de la página va en el `Promise.all` (o en `getAdminData`/`getEmployeeData`), nunca con un `await` suelto en el JSX, que suma su demora a la de todos. Una lista larga que se usa solo a veces se pide al usarla (como el buscador), no con la página.
- **% de una cuenta** (v304, v306): en una cuenta propia o de un asociado, `adjustmentPercent` es solo recargo (se aplica siempre) y un descuento va en `optionalDiscountPercent`, que el empleado marca en cada pago. Un lugar nuevo que guarde esos campos pasa por `splitAccountPercent` (`src/lib/account-percent.ts`).
