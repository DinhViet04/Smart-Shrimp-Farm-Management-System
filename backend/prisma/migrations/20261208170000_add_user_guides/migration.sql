-- CreateTable
CREATE TABLE "user_guides" (
    "key" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "updated_by_id" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "user_guides_pkey" PRIMARY KEY ("key")
);
