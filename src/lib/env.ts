/**
 * Environment variable access, centralized and typed.
 *
 * Variables are grouped by the phase that introduces them (see
 * PROYECTO-ANDES.md §10). We intentionally do NOT hard-require later-phase
 * variables at boot, so Phase 0/1 can run locally without R2, Resend or the
 * WordPress MySQL credentials configured yet. Each accessor throws only when
 * the value is actually needed and missing.
 */

function required(name: string): string {
  const value = process.env[name];
  if (!value || value.length === 0) {
    throw new Error(
      `Missing required environment variable: ${name}. See .env.example.`,
    );
  }
  return value;
}

function optional(name: string): string | undefined {
  const value = process.env[name];
  return value && value.length > 0 ? value : undefined;
}

export const env = {
  /** PostgreSQL connection string (Railway). Required for any DB access. */
  get databaseUrl(): string {
    return required("DATABASE_URL");
  },

  /** Public base URL of the app. Falls back to localhost in development. */
  get appUrl(): string {
    return (
      optional("NEXT_PUBLIC_APP_URL") ?? "http://localhost:3000"
    );
  },

  /** Auth.js session secret. Required once authentication lands (Phase 1). */
  get authSecret(): string {
    return required("AUTH_SECRET");
  },

  /** ¿Está configurado el login con Google? (opcional; Auth.js lee estas envs). */
  get hasGoogleAuth(): boolean {
    return Boolean(optional("AUTH_GOOGLE_ID") && optional("AUTH_GOOGLE_SECRET"));
  },

  /** WordPress / VikRentCar read-only MySQL (Phase 5, dev/testing transport). */
  get wpMysql() {
    return {
      host: required("WP_MYSQL_HOST"),
      port: Number(optional("WP_MYSQL_PORT") ?? "3306"),
      database: required("WP_MYSQL_DATABASE"),
      user: required("WP_MYSQL_USER"),
      password: required("WP_MYSQL_PASSWORD"),
    };
  },

  /** Is the direct MySQL transport configured? (dev/testing) */
  get hasWpMysql(): boolean {
    return Boolean(optional("WP_MYSQL_HOST"));
  },

  /** WordPress REST transport via the Andes mu-plugin (Phase 5, production). */
  get wpRest() {
    return {
      url: required("WP_REST_URL"),
      token: required("WP_REST_TOKEN"),
    };
  },

  /** Is the REST transport configured? (preferred in production) */
  get hasWpRest(): boolean {
    return Boolean(optional("WP_REST_URL"));
  },

  /**
   * Token de escritura de andes-sync (v198, `ANDES_SYNC_WRITE_TOKEN` en el
   * wp-config): solo lo usan los bloqueos de autos que Andes publica en la
   * web. Distinto del de lectura, así una filtración del sync no deja
   * escribir. Sin él, los bloqueos quedan solo en Andes ("sin publicar").
   */
  get wpRestWriteToken(): string | undefined {
    return optional("WP_REST_WRITE_TOKEN");
  },

  /** Host público del WordPress (para armar links al admin de VikRentCar). Deriva del host de WP_REST_URL; ausente si no está configurado. */
  get wpSiteUrl(): string | undefined {
    const url = optional("WP_REST_URL");
    if (!url) return undefined;
    try {
      return new URL(url).origin;
    } catch {
      return undefined;
    }
  },

  /** Shared secret guarding the /api/sync endpoint against the Railway cron. */
  get cronSecret(): string {
    return required("CRON_SECRET");
  },
  get hasCronSecret(): boolean {
    return Boolean(optional("CRON_SECRET"));
  },

  /** Sync window and options (Phase 5). Sensible defaults for the current volume. */
  get sync() {
    return {
      daysBack: Number(optional("SYNC_WINDOW_DAYS_BACK") ?? "2"),
      // 120 días para adelante: las reservas entran con meses de anticipación
      // (una rentadora vende para la temporada). Con 60 las reservas a >2 meses
      // no se importaban. Configurable por env.
      daysForward: Number(optional("SYNC_WINDOW_DAYS_FORWARD") ?? "120"),
      // Traemos las `standby` (sin confirmar) por defecto: se muestran en naranja
      // en el calendario y el resto. Poné SYNC_INCLUDE_STANDBY="false" para excluirlas.
      includeStandby: optional("SYNC_INCLUDE_STANDBY") !== "false",
    };
  },

  /** Cloudflare R2 object storage (Phase 2). */
  get r2() {
    return {
      accountId: required("R2_ACCOUNT_ID"),
      accessKeyId: required("R2_ACCESS_KEY_ID"),
      secretAccessKey: required("R2_SECRET_ACCESS_KEY"),
      bucket: optional("R2_BUCKET") ?? "andes-media",
    };
  },

  /** Resend transactional email (Phase 2). */
  get email() {
    return {
      resendApiKey: required("RESEND_API_KEY"),
      from: required("EMAIL_FROM"),
      admin: required("ADMIN_EMAIL"),
    };
  },

  /** Claude (Anthropic) para normalización de categorías y extracción de
   *  respaldo en precios de competencia (src/lib/competitor-prices). */
  get llm() {
    return { apiKey: required("ANTHROPIC_API_KEY") };
  },
  get hasLlm(): boolean {
    return Boolean(optional("ANTHROPIC_API_KEY"));
  },

  /** Clave de cifrado (AES-256-GCM) para credenciales guardadas en la base,
   *  ej. el access token de WhatsApp (src/lib/encryption.ts). Hex de 64
   *  caracteres (32 bytes): `openssl rand -hex 32`. */
  get encryptionKey(): string {
    return required("ENCRYPTION_KEY");
  },
} as const;
