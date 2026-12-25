-- Client-encrypted label uniqueness: keyed digest columns replace plaintext unique keys.

ALTER TABLE "Envelope" ADD COLUMN "nameHash" TEXT;

UPDATE "Envelope" SET "nameHash" = encode(sha256(convert_to(trim("name"), 'UTF8')), 'hex') WHERE "nameHash" IS NULL;

ALTER TABLE "Envelope" ALTER COLUMN "nameHash" SET NOT NULL;

DROP INDEX IF EXISTS "Envelope_userId_name_key";

CREATE UNIQUE INDEX "Envelope_userId_nameHash_key" ON "Envelope"("userId", "nameHash");

ALTER TABLE "Tag" ADD COLUMN "nameHash" TEXT;

UPDATE "Tag" SET "nameHash" = encode(sha256(convert_to(trim("name"), 'UTF8')), 'hex') WHERE "nameHash" IS NULL;

ALTER TABLE "Tag" ALTER COLUMN "nameHash" SET NOT NULL;

DROP INDEX IF EXISTS "Tag_userId_name_key";

CREATE UNIQUE INDEX "Tag_userId_nameHash_key" ON "Tag"("userId", "nameHash");

ALTER TABLE "PayeeDisplayAlias" ADD COLUMN "sourceHash" TEXT;

UPDATE "PayeeDisplayAlias" SET "sourceHash" = encode(sha256(convert_to("sourceNormalized", 'UTF8')), 'hex') WHERE "sourceHash" IS NULL;

ALTER TABLE "PayeeDisplayAlias" ALTER COLUMN "sourceHash" SET NOT NULL;

DROP INDEX IF EXISTS "PayeeDisplayAlias_userId_sourceNormalized_key";

CREATE UNIQUE INDEX "PayeeDisplayAlias_userId_sourceHash_key" ON "PayeeDisplayAlias"("userId", "sourceHash");