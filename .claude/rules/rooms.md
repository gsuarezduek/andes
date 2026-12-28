---
paths:
  - "src/app/*/rooms/**"
  - "src/app/api/rooms/**"
  - "src/components/rooms/**"
  - "src/lib/rooms/**"
  - "src/lib/room-*"
  - "src/lib/calendar.ts"
  - "src/lib/agenda*"
  - "src/lib/api/tools/**"
---

# Habitaciones

- **Habitaciones:** toda consulta de estadías que pase por `toBookingViews` lleva `include: BOOKING_PAYMENTS_COUNT`; "ocupada" = no `mirrored` y `countsAsOccupancy` (`src/lib/rooms/queries.ts`).
