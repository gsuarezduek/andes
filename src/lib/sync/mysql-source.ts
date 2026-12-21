import "server-only";
import { parseAndesBlockRef } from "@/lib/vehicle-blocks/core";
import mysql from "mysql2/promise";
import { env } from "@/lib/env";
import type {
  BookingSource,
  RawBooking,
  RawCar,
  RawLocationCatalog,
  RawOptional,
  RawPaymentGatewayCatalog,
  RawCarRate,
  RawSeason,
  SyncWindow,
} from "./types";
import { parseIdCars } from "./rates";
import { parseIdPayment, priceAdjustmentFromRow } from "./payment-gateways";

/**
 * Adaptador de solo lectura contra el MySQL de VikRentCar (Hostinger).
 * Pensado para pruebas locales contra datos reales. En producción se prefiere
 * el transporte REST (no expone el MySQL a internet). Ver docs/wordpress-mapping.md.
 *
 * Prefijo de tablas: `wp_vikrentcar_`. La resolución del cliente hace LEFT JOIN
 * a `customers` (preferido) y cae a los campos de la propia orden (77% de las
 * confirmadas no tienen `customers_orders`).
 */
const PREFIX = "wp_vikrentcar_";

type OrderRow = {
  id: number;
  adminnotes?: string | null;
  status: string | null;
  idcar: number | null;
  carindex: number | null;
  ritiro: number | null;
  consegna: number | null;
  ts: number | null;
  days: number | null;
  lang: string | null;
  nominative: string | null;
  custmail: string | null;
  phone: string | null;
  custdata: string | null;
  country: string | null;
  order_total: string | number | null;
  totpaid: string | number | null;
  car_cost: string | number | null;
  car_name: string | null;
  pickup_place: string | null;
  return_place: string | null;
  optionals: string | null;
  idpayment: string | null;
  coupon: string | null;
  c_first: string | null;
  c_last: string | null;
  c_email: string | null;
  c_phone: string | null;
  c_docnum: string | null;
};

type CarRow = {
  id: number;
  name: string | null;
  units: number | null;
  base1: string | number | null;
  avail: number | null;
  idcat: string | null;
  idcarat: string | null;
};
type SeasonRow = {
  from: number | null;
  to: number | null;
  year: number | null;
  diffcost: string | number | null;
  idcars: string | null;
  type: number | null;
};

function clean(v: string | null): string | null {
  if (v == null) return null;
  const t = v.trim();
  return t.length > 0 ? t : null;
}

/** Decimal de MySQL (llega como string) → number, o null. */
function num(v: string | number | null): number | null {
  if (v == null) return null;
  const n = typeof v === "number" ? v : Number(v);
  return Number.isFinite(n) ? n : null;
}

/** idpayment de VikRentCar ("1=Transferencia de Banco") → "Transferencia de Banco". */
export function paymentMethodName(v: string | null): string | null {
  const t = clean(v);
  if (t == null) return null;
  const eq = t.indexOf("=");
  const name = eq >= 0 ? t.slice(eq + 1).trim() : t;
  return name.length > 0 ? name : null;
}

/**
 * coupon de VikRentCar ("10;23000;MDZLOVER" = % de descuento; monto del
 * descuento; código) → "MDZLOVER". Andes solo muestra el código, no aplica el
 * descuento. Si no hay `;` se asume que el valor ya es el código tal cual.
 */
export function couponCode(v: string | null): string | null {
  const t = clean(v);
  if (t == null) return null;
  const parts = t
    .split(";")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);
  return parts.length > 0 ? parts[parts.length - 1] : null;
}

export class MysqlBookingSource implements BookingSource {
  readonly kind = "mysql" as const;
  private pool: mysql.Pool | null = null;

  private getPool(): mysql.Pool {
    if (!this.pool) {
      const c = env.wpMysql;
      this.pool = mysql.createPool({
        host: c.host,
        port: c.port,
        database: c.database,
        user: c.user,
        password: c.password,
        connectionLimit: 2,
        // Solo lectura: no permitimos sentencias múltiples.
        multipleStatements: false,
        timezone: "Z",
      });
    }
    return this.pool;
  }

  async fetchBookings(window: SyncWindow): Promise<RawBooking[]> {
    const statuses = window.includeStandby
      ? ["confirmed", "cancelled", "standby"]
      : ["confirmed", "cancelled"];
    const placeholders = statuses.map(() => "?").join(", ");

    const sql = `
      SELECT o.id, o.status, o.idcar, o.carindex, o.ritiro, o.consegna, o.ts,
             o.days, o.lang, o.nominative, o.custmail, o.phone,
             o.custdata, o.country, o.order_total, o.totpaid, o.car_cost, o.optionals,
             o.idpayment, o.coupon, o.adminnotes,
             car.name AS car_name, pp.name AS pickup_place, rp.name AS return_place,
             c.first_name AS c_first, c.last_name AS c_last,
             c.email AS c_email, c.phone AS c_phone, c.docnum AS c_docnum
      FROM \`${PREFIX}orders\` o
      LEFT JOIN \`${PREFIX}customers_orders\` co ON co.idorder = o.id
      LEFT JOIN \`${PREFIX}customers\` c ON c.id = co.idcustomer
      LEFT JOIN \`${PREFIX}cars\` car ON car.id = o.idcar
      LEFT JOIN \`${PREFIX}places\` pp ON pp.id = o.idplace
      LEFT JOIN \`${PREFIX}places\` rp ON rp.id = o.idreturnplace
      WHERE o.status IN (${placeholders})
        AND (
          (o.ritiro BETWEEN ? AND ?) OR
          (o.consegna BETWEEN ? AND ?)
        )
      GROUP BY o.id
      ORDER BY o.id DESC`;

    const params = [
      ...statuses,
      window.fromUnix,
      window.toUnix,
      window.fromUnix,
      window.toUnix,
    ];
    const [rows] = await this.getPool().query<mysql.RowDataPacket[]>(sql, params);
    return (rows as OrderRow[]).map(normalizeOrder);
  }

  async fetchCars(): Promise<RawCar[]> {
    const sql = `SELECT c.id, c.name, c.units, c.avail, c.idcat, c.idcarat,
        (SELECT MIN(d.cost) FROM \`${PREFIX}dispcost\` d WHERE d.idcar = c.id AND d.days = 1) AS base1
      FROM \`${PREFIX}cars\` c ORDER BY c.id`;
    const pool = this.getPool();
    const [[rows], [carats], [cats]] = await Promise.all([
      pool.query<mysql.RowDataPacket[]>(sql),
      pool.query<mysql.RowDataPacket[]>(`SELECT id, name FROM \`${PREFIX}caratteristiche\``),
      pool.query<mysql.RowDataPacket[]>(`SELECT id, name FROM \`${PREFIX}categories\``),
    ]);
    const names = (list: mysql.RowDataPacket[]) => new Map(list.map((r) => [Number(r.id), clean(r.name as string | null)]));
    const caratNames = names(carats);
    const catNames = names(cats);
    // "4;7;" → nombres (mismo formato que usa VikRentCar en idcat/idcarat).
    const resolve = (ids: string | null, map: Map<number, string | null>) =>
      (ids ?? "")
        .split(";")
        .map((x) => map.get(Number(x)))
        .filter((n): n is string => Boolean(n));
    return (rows as CarRow[]).map((r) => ({
      id: r.id,
      name: clean(r.name) ?? `Modelo ${r.id}`,
      units: Math.max(1, r.units ?? 1),
      baseDailyRate: num(r.base1),
      avail: r.avail == null ? null : r.avail === 1,
      characteristics: resolve(r.idcarat, caratNames),
      categories: resolve(r.idcat, catNames),
    }));
  }

  async fetchSeasons(): Promise<RawSeason[]> {
    // Temporadas en porcentaje (val_pcent=2): recargos (type=1) y descuentos
    // (type=2, con el % en negativo), igual que /seasons de andes-sync 1.18.0.
    const sql = `SELECT \`from\`, \`to\`, year, diffcost, idcars, type
      FROM \`${PREFIX}seasons\` WHERE type IN (1, 2) AND val_pcent = 2`;
    const [rows] = await this.getPool().query<mysql.RowDataPacket[]>(sql);
    return (rows as SeasonRow[])
      .filter((r) => r.from != null && r.to != null)
      .map((r) => ({
        from: r.from as number,
        to: r.to as number,
        year: r.year ?? null,
        diffPercent: (r.type === 2 ? -1 : 1) * (num(r.diffcost) ?? 0),
        idcars: parseIdCars(r.idcars),
      }));
  }

  async fetchRates(): Promise<RawCarRate[] | null> {
    // Mismo criterio que /rates del plugin: el plan de precios más barato.
    const sql = `SELECT idcar, days, MIN(cost) AS cost FROM \`${PREFIX}dispcost\`
      WHERE days > 0 GROUP BY idcar, days ORDER BY idcar, days`;
    const [rows] = await this.getPool().query<mysql.RowDataPacket[]>(sql);
    return (rows as { idcar: number; days: number; cost: string | number | null }[]).flatMap((r) => {
      const cost = num(r.cost);
      return cost == null ? [] : [{ idcar: Number(r.idcar), days: Number(r.days), cost }];
    });
  }

  async fetchOptionals(): Promise<RawOptional[]> {
    const sql = `SELECT id, name, cost, perday, hmany FROM \`${PREFIX}optionals\` ORDER BY ordering, id`;
    const [rows] = await this.getPool().query<mysql.RowDataPacket[]>(sql);
    return (rows as OptionalRow[]).map((r) => ({
      id: r.id,
      name: clean(r.name) ?? `Opcional ${r.id}`,
      cost: num(r.cost),
      perDay: Number(r.perday) === 1,
      hasMany: Number(r.hmany) === 1,
    }));
  }

  async fetchPaymentGateways(): Promise<RawPaymentGatewayCatalog | null> {
    // Espeja /payments del plugin. Si `gpayments` no tuviera la columna
    // `published`, se toma todo lo que existe en la tabla como activo.
    const pool = this.getPool();
    type GatewayRow = {
      id: number;
      name: string | null;
      published?: number | null;
      charge?: number | string | null;
      ch_disc?: number | null;
      val_pcent?: number | null;
    };
    // De la consulta más completa a la mínima, igual que el plugin.
    const queries = [
      `SELECT id, name, published, charge, val_pcent, ch_disc FROM \`${PREFIX}gpayments\` ORDER BY id`,
      `SELECT id, name, published FROM \`${PREFIX}gpayments\` ORDER BY id`,
      `SELECT id, name FROM \`${PREFIX}gpayments\` ORDER BY id`,
    ];
    let rows: GatewayRow[] = [];
    for (const [i, sql] of queries.entries()) {
      try {
        [rows] = (await pool.query<mysql.RowDataPacket[]>(sql)) as unknown as [GatewayRow[]];
        break;
      } catch (e) {
        if (i === queries.length - 1) throw e;
      }
    }
    const [seen] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT DISTINCT idpayment FROM \`${PREFIX}orders\` WHERE idpayment IS NOT NULL AND idpayment <> ''`,
    );
    return {
      gateways: rows.flatMap((r) => {
        const name = clean(r.name);
        if (!name) return [];
        return [
          {
            id: Number(r.id),
            name,
            published: r.published === undefined ? true : Number(r.published) === 1,
            ...(r.charge !== undefined
              ? { priceAdjustment: priceAdjustmentFromRow({ charge: r.charge, ch_disc: r.ch_disc ?? null, val_pcent: r.val_pcent ?? null }) }
              : {}),
          },
        ];
      }),
      seenNames: (seen as { idpayment: string | null }[]).flatMap((r) => {
        const p = parseIdPayment(r.idpayment);
        return p ? [p] : [];
      }),
    };
  }

  async fetchLocationCatalog(): Promise<RawLocationCatalog | null> {
    // Espeja /places del plugin (v1.10.0).
    const pool = this.getPool();
    type PlaceRow = { id: number; name: string | null; ordering: number | null };
    type FeeRow = {
      id: number;
      from: number;
      to: number;
      daily: number | null;
      cost: string | number | null;
      idiva: number | null;
      invert: number | string | null;
      losoverride: string | null;
      any_oneway: number | null;
    };
    type CarPlacesRow = { id: number; idplace: string | null; idretplace: string | null };
    const [places] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT id, name, ordering FROM \`${PREFIX}places\` ORDER BY ordering, id`,
    );
    const [fees] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT id, \`from\`, \`to\`, daily, cost, idiva, invert, losoverride, any_oneway FROM \`${PREFIX}locfees\` ORDER BY id`,
    );
    const [cars] = await pool.query<mysql.RowDataPacket[]>(`SELECT id, idplace, idretplace FROM \`${PREFIX}cars\` ORDER BY id`);
    const [config] = await pool.query<mysql.RowDataPacket[]>(
      `SELECT setting FROM \`${PREFIX}config\` WHERE param = 'ivainclusa'`,
    );
    const taxIncluded = Number((config as { setting: string | null }[])[0]?.setting) === 1;
    const rates = new Map<number, number>();
    if (!taxIncluded) {
      const [iva] = await pool.query<mysql.RowDataPacket[]>(`SELECT id, aliq FROM \`${PREFIX}iva\``);
      for (const r of iva as { id: number; aliq: string | number }[]) rates.set(Number(r.id), Number(r.aliq));
    }
    return {
      places: (places as PlaceRow[]).map((r) => ({
        id: Number(r.id),
        name: clean(r.name) ?? `Lugar ${r.id}`,
        ordering: Number(r.ordering ?? 0),
      })),
      fees: (fees as FeeRow[]).map((r) => ({
        id: Number(r.id),
        from: Number(r.from),
        to: Number(r.to),
        daily: Number(r.daily) === 1,
        cost: num(r.cost) ?? 0,
        taxPercent: taxIncluded ? 0 : (rates.get(Number(r.idiva)) ?? 0),
        invert: Number(r.invert) === 1,
        anyOneway: Number(r.any_oneway) === 1,
        losOverride: parseLosOverride(r.losoverride),
      })),
      carPlaces: (cars as CarPlacesRow[]).map((r) => ({
        idcar: Number(r.id),
        pickup: parseIdList(r.idplace),
        return: parseIdList(r.idretplace),
      })),
    };
  }

  async close(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
    }
  }
}

type OptionalRow = {
  id: number;
  name: string | null;
  cost: string | number | null;
  perday: number | null;
  hmany: number | null;
};

/** "3:20000_7:0_" (locfees.losoverride) → [{ days: 3, cost: 20000 }, { days: 7, cost: 0 }]. */
export function parseLosOverride(v: string | null): { days: number; cost: number }[] {
  return (v ?? "").split("_").flatMap((part) => {
    const [days, cost] = part.split(":");
    const d = Number(days);
    const c = Number(cost);
    return Number.isInteger(d) && d > 0 && cost != null && cost.trim() !== "" && Number.isFinite(c) ? [{ days: d, cost: c }] : [];
  });
}

/** "1;3;5;" (cars.idplace/idretplace) → [1, 3, 5]. */
export function parseIdList(v: string | null): number[] {
  return (v ?? "").split(";").flatMap((part) => {
    const id = Number(part.trim());
    return Number.isInteger(id) && id > 0 ? [id] : [];
  });
}

function normalizeOrder(r: OrderRow): RawBooking {
  const name =
    clean([r.c_first, r.c_last].filter(Boolean).join(" ")) ??
    clean(r.nominative) ??
    "Sin nombre";
  return {
    wpBookingId: r.id,
    status: (r.status ?? "").toLowerCase(),
    idcar: r.idcar ?? null,
    carindex: r.carindex ?? null,
    startUnix: r.ritiro ?? 0,
    endUnix: r.consegna ?? 0,
    andesBlockId: parseAndesBlockRef(r.adminnotes),
    createdUnix: r.ts ?? null,
    days: r.days ?? null,
    lang: clean(r.lang),
    clientName: name,
    clientEmail: clean(r.c_email) ?? clean(r.custmail),
    clientPhone: clean(r.c_phone) ?? clean(r.phone),
    clientDocNumber: clean(r.c_docnum),
    clientCountry: clean(r.country),
    custData: clean(r.custdata),
    orderTotal: num(r.order_total),
    paid: num(r.totpaid),
    carCost: num(r.car_cost),
    carName: clean(r.car_name),
    pickupPlace: clean(r.pickup_place),
    returnPlace: clean(r.return_place),
    optionals: clean(r.optionals),
    paymentMethod: paymentMethodName(r.idpayment),
    couponCode: couponCode(r.coupon),
    // Los comprobantes (v177) solo llegan por andes-sync: el archivo no se puede servir desde MySQL.
    receipts: null,
  };
}
