-- CreateTable
CREATE TABLE "task_streak_days" (
    "day" DATE NOT NULL,
    "scope" TEXT NOT NULL,
    "clean" BOOLEAN NOT NULL,
    "overdue" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "task_streak_days_pkey" PRIMARY KEY ("day","scope")
);

-- CreateIndex
CREATE INDEX "task_streak_days_scope_idx" ON "task_streak_days"("scope");
