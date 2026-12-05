-- CreateTable
CREATE TABLE "farm_invitations" (
    "id" TEXT NOT NULL,
    "farm_id" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "role" "Role" NOT NULL,
    "invited_by_id" TEXT,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "farm_invitations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "farm_invitations_farm_id_email_key" ON "farm_invitations"("farm_id", "email");

-- CreateIndex
CREATE INDEX "farm_invitations_farm_id_expires_at_idx" ON "farm_invitations"("farm_id", "expires_at");

-- AddForeignKey
ALTER TABLE "farm_invitations" ADD CONSTRAINT "farm_invitations_farm_id_fkey" FOREIGN KEY ("farm_id") REFERENCES "farms"("id") ON DELETE CASCADE ON UPDATE CASCADE;
