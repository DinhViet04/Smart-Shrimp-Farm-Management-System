-- Ca điều trị sức khỏe tôm nhiều đợt (tách biệt hoàn toàn với incidents — sự cố trang trại)

-- CreateEnum
CREATE TYPE "ShrimpTreatmentStatus" AS ENUM ('OPEN', 'TREATING', 'RECOVERED');

-- CreateEnum
CREATE TYPE "ShrimpTreatmentEventType" AS ENUM ('OPENED', 'RECHECK', 'TREATMENT', 'RECOVERED', 'REOPENED');

-- CreateTable
CREATE TABLE "shrimp_treatment_cases" (
    "id" TEXT NOT NULL,
    "farm_id" TEXT NOT NULL,
    "pond_id" TEXT NOT NULL,
    "crop_id" TEXT NOT NULL,
    "health_record_id" TEXT NOT NULL,
    "opened_by" TEXT NOT NULL,
    "status" "ShrimpTreatmentStatus" NOT NULL DEFAULT 'OPEN',
    "started_at" TIMESTAMP(3),
    "resolved_at" TIMESTAMP(3),
    "result_note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "shrimp_treatment_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shrimp_treatment_steps" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "step_no" INTEGER,
    "event_type" "ShrimpTreatmentEventType" NOT NULL,
    "author_id" TEXT NOT NULL,
    "treatment" TEXT,
    "observation" TEXT,
    "result" TEXT,
    "medicines" JSONB,
    "health_status" "ShrimpHealthStatus",
    "affected_percentage" DOUBLE PRECISION,
    "health_record_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shrimp_treatment_steps_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "shrimp_treatment_cases_health_record_id_key" ON "shrimp_treatment_cases"("health_record_id");

-- CreateIndex
CREATE INDEX "shrimp_treatment_cases_farm_id_status_updated_at_idx" ON "shrimp_treatment_cases"("farm_id", "status", "updated_at");

-- CreateIndex
CREATE INDEX "shrimp_treatment_cases_pond_id_crop_id_status_idx" ON "shrimp_treatment_cases"("pond_id", "crop_id", "status");

-- CreateIndex
CREATE INDEX "shrimp_treatment_steps_case_id_created_at_idx" ON "shrimp_treatment_steps"("case_id", "created_at");

-- AddForeignKey
ALTER TABLE "shrimp_treatment_cases" ADD CONSTRAINT "shrimp_treatment_cases_health_record_id_fkey" FOREIGN KEY ("health_record_id") REFERENCES "shrimp_health_records"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shrimp_treatment_cases" ADD CONSTRAINT "shrimp_treatment_cases_opened_by_fkey" FOREIGN KEY ("opened_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shrimp_treatment_steps" ADD CONSTRAINT "shrimp_treatment_steps_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "shrimp_treatment_cases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shrimp_treatment_steps" ADD CONSTRAINT "shrimp_treatment_steps_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

