-- Link concierge transcript rows to the authenticated customer when known so
-- data-portability and erasure requests can cover AI conversation content.
ALTER TABLE "AgentChatTurn" ADD COLUMN "customerId" TEXT;

ALTER TABLE "AgentChatTurn"
  ADD CONSTRAINT "AgentChatTurn_customerId_fkey"
  FOREIGN KEY ("customerId") REFERENCES "Customer"("id")
  ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "AgentChatTurn_customerId_createdAt_idx"
  ON "AgentChatTurn"("customerId", "createdAt");
