-- Allow exactly one kind of change to a ledger row: clearing actorId when the staff account that made
-- the entry is deleted (ON DELETE SET NULL). Every other change is still refused.
CREATE OR REPLACE FUNCTION "credit_ledger_no_update"() RETURNS trigger AS $$
BEGIN
  IF NEW."actorId" IS NULL AND OLD."actorId" IS NOT NULL
     AND NEW."id" = OLD."id" AND NEW."userId" = OLD."userId" AND NEW."delta" = OLD."delta"
     AND NEW."balanceAfter" = OLD."balanceAfter" AND NEW."reason" = OLD."reason"
     AND NEW."note" IS NOT DISTINCT FROM OLD."note" AND NEW."jobId" IS NOT DISTINCT FROM OLD."jobId"
     AND NEW."orderId" IS NOT DISTINCT FROM OLD."orderId" AND NEW."createdAt" = OLD."createdAt" THEN
    RETURN NEW;
  END IF;
  RAISE EXCEPTION 'CreditLedger rows are append-only';
END;
$$ LANGUAGE plpgsql;