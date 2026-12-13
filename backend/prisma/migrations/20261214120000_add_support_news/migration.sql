CREATE TABLE "support_news" (
    "id" TEXT NOT NULL,
    "source_ticket_id" TEXT,
    "guide_article_id" TEXT,
    "title" TEXT NOT NULL,
    "content" TEXT NOT NULL,
    "published_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "support_news_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "support_news_source_ticket_id_key" ON "support_news"("source_ticket_id");
CREATE INDEX "support_news_published_at_idx" ON "support_news"("published_at");

ALTER TABLE "support_news" ADD CONSTRAINT "support_news_source_ticket_id_fkey"
FOREIGN KEY ("source_ticket_id") REFERENCES "support_tickets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "support_news" ADD CONSTRAINT "support_news_guide_article_id_fkey"
FOREIGN KEY ("guide_article_id") REFERENCES "user_guide_articles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "support_news" ENABLE ROW LEVEL SECURITY;
