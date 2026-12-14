/**
 * Tipos compartidos del sync con VikRentCar (Fase 5).
 *
 * El motor de sincronización es agnóstico del transporte: consume un
 * `BookingSource` que devuelve reservas y modelos ya **normalizados** a esta
 * forma. Hay dos implementaciones intercambiables:
 *   - MySQL directo (`mysql-source.ts`) — para pruebas contra datos reales.
 *   - REST vía mu-plugin (`rest-source.ts`) — transporte de producción.
 *
 * Contra WordPress: SOLO lectura. Ver docs/wordpress-mapping.md.
 */

/** Estado crudo de una orden de VikRentCar. */
export type RawStatus = "confirmed" | "cancelled" | "standby" | (string & {});

/**
 * Una orden de VikRentCar, con el cliente ya resuelto (join a `customers` con
 * fallback a los campos de la propia orden). Timestamps en Unix segundos (UTC).
 */
export type RawBooking = {
  wpBookingId: number;
  status: RawStatus;
  /** Modelo (idcar) y unidad (carindex). `carindex` NULL → sin unidad asignada. */
  idcar: number | null;
  carindex: number | null;
  startUnix: number; // ritiro
  endUnix: number; // consegna
  createdUnix: number | null; // ts
  days: number | null;
  lang: string | null; // preselección de idioma (es/en)
  clientName: string;
  clientEmail: string | null;
  clientPhone: string | null;
  clientDocNumber: string | null;
  clientCountry: string | null; // orders.country (~24%): país del cliente
  // Datos económicos de la orden (referencia; ver docs/wordpress-mapping.md).
  custData: string | null; // custdata: info de la reserva (texto libre del staff)
  orderTotal: number | null; // order_total (con extras)
  paid: number | null; // totpaid: pagado/anticipo (precarga "Seña"; baja cobertura, crece con Andes Pay Stripe)
  carCost: number | null; // car_cost (tarifa del auto, sin extras)
  carName: string | null; // cars.name (vía idcar): modelo, para reservas sin unidad
  pickupPlace: string | null; // places.name (idplace)
  returnPlace: string | null; // places.name (idreturnplace)
  optionals: string | null; // orders.optionals: "id:cantidad;" (ver optionals.ts)
  paymentMethod: string | null; // orders.idpayment, solo el nombre (ej. "Stripe"); sin paymentlog
  couponCode: string | null; // orders.coupon: solo el código (ej. "MDZLOVER"); el %/monto del descuento no se trae
  /**
   * Comprobantes de pago que el cliente subió desde la página de la orden
   * (VikRentCar de MDZ + andes-sync ≥ 1.12.0, v177). `null` = la fuente no los
   * trae (plugin viejo, grupo Económico apagado o adaptador MySQL): no se pisa
   * lo guardado. `[]` = ninguno.
   */
  receipts?: RawReceipt[] | null;
  /**
   * Bloqueo de un auto cargado desde Andes (v198, andes-sync ≥ 1.13.0): id
   * del `VehicleBlock`, sacado de la marca en `orders.adminnotes`. Esas
   * órdenes nunca se importan como reservas. `null`/ausente = orden normal.
   */
  andesBlockId?: string | null;
};

/** Un comprobante de pago subido en la web. `ts` es Unix real (UTC), no la hora de pared de VRC. */
export type RawReceipt = {
  id: number;
  ts: number;
  mime: string;
  /** true si al subirlo el auto quedó bloqueado; false si ya no estaba libre. */
  locked: boolean;
};

/**
 * Un opcional del catálogo `wp_vikrentcar_optionals` (GPS, packs de km, mejora de
 * seguro, …). La lógica de clasificación/importe vive en `optionals.ts`.
 */
export type RawOptional = {
  id: number;
  name: string;
  cost: number | null; // costo unitario
  perDay: boolean; // se cobra por día (perday=1)
  hasMany: boolean; // admite cantidad (hmany=1)
};

/**
 * Descuento o recargo que VikRentCar aplica al total de la orden cuando se
 * paga con ese método (`gpayments.charge` + `ch_disc` + `val_pcent`).
 * `value` con signo: negativo = descuento (ej. −5), positivo = recargo.
 */
export type RawPriceAdjustment = { value: number; unit: "percent" | "fixed" };

/** Un método de pago de `wp_vikrentcar_gpayments`. */
export type RawPaymentGateway = {
  id: number;
  name: string;
  published: boolean; // activo en VikRentCar
  /**
   * null = sin descuento ni recargo. `undefined` = sin dato (plugin < v1.9.0
   * o tabla sin esas columnas): Andes no toca lo que ya tenía guardado.
   */
  priceAdjustment?: RawPriceAdjustment | null;
};

/**
 * Métodos de pago de VikRentCar (`/payments` del plugin, v1.8.0+): los que
 * existen hoy (`gateways`) y cada par id/nombre que aparece en las órdenes
 * (`seenNames`, de `orders.idpayment` "8=Stripe"). Con los dos se detecta un
 * renombre: mismo id, nombre distinto.
 */
export type RawPaymentGatewayCatalog = {
  gateways: RawPaymentGateway[];
  seenNames: { id: number; name: string }[];
};

/** Un modelo de `wp_vikrentcar_cars`, para el seed inicial de la flota. */
export type RawCar = {
  id: number; // → vehicles.wp_car_id
  name: string; // ej. "Renault Kwid Iconic 1.0"
  units: number; // cantidad de unidades físicas
  // Tarifa base por 1 día (wp_vikrentcar_dispcost, days=1). Sin ajuste de
  // temporada — el motor la aplica. Null si el modelo no tiene tarifa cargada.
  baseDailyRate: number | null;
  // Toggle de disponibilidad del modelo en VikRentCar (`avail`). `null` si el
  // plugin instalado es viejo y no lo manda (no se sabe → no se toca el archivo).
  avail: boolean | null;
  // Nombres de las características (`idcarat` → caratteristiche, ej.
  // "Transmisión: Manual") y categorías (`idcat` → categories, ej. "SUV") del
  // modelo. Plugin v1.11.0; `null` = plugin viejo (no se toca lo guardado).
  characteristics: string[] | null;
  categories: string[] | null;
};

/**
 * Una temporada de `wp_vikrentcar_seasons` (solo las de ajuste porcentual, que
 * son las que usa MDZ). `from`/`to` son segundos dentro del año (día del año ×
 * 86400); `year` fija el año o es null (recurrente cada año). Ver
 * docs/wordpress-mapping.md.
 */
/** Precio TOTAL de alquilar `days` días un modelo (`dispcost`, plugin v1.16.0). */
export type RawCarRate = { idcar: number; days: number; cost: number };

export type RawSeason = {
  from: number;
  to: number;
  year: number | null;
  diffPercent: number; // % a sumar sobre la tarifa base
  idcars: number[]; // modelos (idcar) a los que aplica
};

/**
 * Lugares de retiro/devolución y costos de traslado (`/places` del plugin,
 * v1.10.0): `wp_vikrentcar_places`, `wp_vikrentcar_locfees` y los lugares
 * habilitados de cada modelo (`cars.idplace`/`idretplace`, vacío = todos).
 * El cálculo vive en `src/lib/location-fees.ts`.
 */
export type RawLocationCatalog = {
  places: { id: number; name: string; ordering: number }[];
  fees: {
    id: number;
    from: number;
    to: number;
    daily: boolean;
    cost: number;
    taxPercent: number;
    invert: boolean;
    anyOneway: boolean;
    losOverride: { days: number; cost: number }[];
  }[];
  carPlaces: { idcar: number; pickup: number[]; return: number[] }[];
};

/** Ventana temporal (Unix segundos) sobre la que se sincroniza. */
export type SyncWindow = { fromUnix: number; toUnix: number; includeStandby: boolean };

/** Fuente de reservas. Toda implementación es de SOLO lectura sobre WordPress. */
export interface BookingSource {
  readonly kind: "mysql" | "rest";
  /** Reservas cuyo retiro o devolución cae dentro de la ventana. */
  fetchBookings(window: SyncWindow): Promise<RawBooking[]>;
  /** Modelos de la flota (para el seed inicial de `vehicles` y sus tarifas). */
  fetchCars(): Promise<RawCar[]>;
  /** Temporadas de ajuste de tarifa (porcentaje). */
  fetchSeasons(): Promise<RawSeason[]>;
  /** Precios por cantidad de días (v220). Null = sin dato (plugin < v1.16.0 o grupo "Tarifa" apagado). */
  fetchRates?(): Promise<RawCarRate[] | null>;
  /** Catálogo de opcionales (packs de km, mejora de seguro, …). */
  fetchOptionals(): Promise<RawOptional[]>;
  /** Métodos de pago de VikRentCar. Null = sin dato (plugin viejo o grupo apagado). */
  fetchPaymentGateways(): Promise<RawPaymentGatewayCatalog | null>;
  /** Lugares y costos de traslado. Null = sin dato (plugin < v1.10.0 o grupo "Tarifa" apagado). */
  fetchLocationCatalog(): Promise<RawLocationCatalog | null>;
  /** Cierra conexiones abiertas (no-op en REST). */
  close?(): Promise<void>;
}
