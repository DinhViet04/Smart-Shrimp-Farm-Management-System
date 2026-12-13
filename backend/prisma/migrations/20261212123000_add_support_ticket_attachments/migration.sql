CREATE TABLE "support_ticket_attachments" (
    "ticket_id" TEXT NOT NULL,
    "content_type" TEXT NOT NULL,
    "content" BYTEA NOT NULL,

    CONSTRAINT "support_ticket_attachments_pkey" PRIMARY KEY ("ticket_id")
);

ALTER TABLE "support_ticket_attachments"
ADD CONSTRAINT "support_ticket_attachments_ticket_id_fkey"
FOREIGN KEY ("ticket_id") REFERENCES "support_tickets"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "support_ticket_attachments" ENABLE ROW LEVEL SECURITY;
