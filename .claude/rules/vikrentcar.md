---
paths:
  - "src/lib/sync/**"
  - "src/lib/vikrentcar.ts"
  - "src/lib/rental-web-hold/**"
  - "src/lib/web-order-edit/**"
  - "src/lib/vehicle-blocks/**"
  - "src/lib/usd-pricing/**"
  - "src/lib/web-rate*"
  - "src/lib/location-*"
  - "src/app/*/sync/**"
  - "src/app/*/rates/**"
  - "src/app/api/sync/**"
  - "src/app/api/usd-pricing/**"
  - "wordpress-plugin/**"
  - "docs/wordpress-mapping.md"
---

# VikRentCar, sync y plugins de WordPress

- Tablas con prefijo de WordPress, típicamente `wp_vikrentcar_*`: `orders`, `customers`, `customers_orders`, `cars`, `categories`, `places`, `busy`. Los nombres de columnas derivan del italiano: `ritiro` = retiro/pickup, `consegna` = devolución/drop-off (ambos timestamps Unix).
- Una orden referencia el modelo (`idcar`) y la unidad (`carindex`). Nuestro vehículo físico mapea al par (`idcar`, `carindex`) vía `vehicles.wp_car_id` + `vehicles.wp_car_index`.
- Importar solo órdenes `confirmed` (estado `standby` configurable). El `id` de la orden se guarda como `rentals.wp_booking_id`.
- **Verificar el esquema real en Fase 0** contra la versión instalada antes de programar el sync, y documentarlo en `docs/wordpress-mapping.md`. No asumir nombres de columnas sin verlos.
- **Sync de VikRentCar:** nunca pisa `Rental.pricing` (contrato del empleado) ni lo que el empleado corrigió (`clientEditedAt`, `placesEditedAt`, `bookingNoteEditedAt`); solo escribe los `booking_*`. Contra WordPress, solo `SELECT`.
- Plugins de WordPress: el zip se arma comprimiendo la carpeta del plugin, no los archivos sueltos de adentro (si no, quedan dos copias activas y da un fatal error).
