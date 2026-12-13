-- AlterTable
ALTER TABLE "tasks" ADD COLUMN     "alert_key" TEXT,
ADD COLUMN     "details" TEXT,
ADD COLUMN     "link_href" TEXT;

-- CreateTable
CREATE TABLE "task_alerts" (
    "key" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_alerts_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE INDEX "tasks_alert_key_idx" ON "tasks"("alert_key");
