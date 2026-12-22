-- v273: un solo dólar en la web y aviso de retiros a más de N días.
ALTER TABLE "pricing_fx_settings" ADD COLUMN "web_notice_enabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "pricing_fx_settings" ADD COLUMN "web_notice_days" INTEGER NOT NULL DEFAULT 30;

ALTER TABLE "pricing_publish" ADD COLUMN "web_fx_sent" JSONB;
ALTER TABLE "pricing_publish" ADD COLUMN "web_fx_sent_at" TIMESTAMP(3);
ALTER TABLE "pricing_publish" ADD COLUMN "web_fx_error" TEXT;
