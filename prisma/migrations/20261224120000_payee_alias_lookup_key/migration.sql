-- PayeeDisplayAlias: privacy-preserving lookup key for encrypted alias rows.

ALTER TABLE "PayeeDisplayAlias" ADD COLUMN "sourceLookupKey" TEXT;

UPDATE "PayeeDisplayAlias"
SET "sourceLookupKey" = 'leg:' || "sourceNormalized"
WHERE "sourceLookupKey" IS NULL;

ALTER TABLE "PayeeDisplayAlias" ALTER COLUMN "sourceLookupKey" SET NOT NULL;

DROP INDEX IF EXISTS "PayeeDisplayAlias_userId_sourceNormalized_key";

CREATE UNIQUE INDEX "PayeeDisplayAlias_userId_sourceLookupKey_key"
ON "PayeeDisplayAlias"("userId", "sourceLookupKey");