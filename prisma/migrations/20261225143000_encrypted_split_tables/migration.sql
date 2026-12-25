-- Split-table Full E2EE architecture (EncryptedTransaction / EncryptedPendingTransaction)
ALTER TABLE "Transaction" DROP COLUMN IF EXISTS "encryptedPayload";
ALTER TABLE "Transaction" DROP COLUMN IF EXISTS "encryptionVersion";

CREATE TABLE IF NOT EXISTS "EncryptedTransaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "encryptedPayload" TEXT NOT NULL,
    "encryptionVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EncryptedTransaction_pkey" PRIMARY KEY ("id")
);

CREATE TABLE IF NOT EXISTS "EncryptedPendingTransaction" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "encryptedPayload" TEXT NOT NULL,
    "encryptionVersion" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "EncryptedPendingTransaction_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "EncryptedTransaction_userId_updatedAt_idx" ON "EncryptedTransaction"("userId", "updatedAt");
CREATE INDEX IF NOT EXISTS "EncryptedPendingTransaction_userId_idx" ON "EncryptedPendingTransaction"("userId");
CREATE INDEX IF NOT EXISTS "EncryptedPendingTransaction_userId_createdAt_idx" ON "EncryptedPendingTransaction"("userId", "createdAt");

ALTER TABLE "EncryptedTransaction" ADD CONSTRAINT "EncryptedTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "EncryptedPendingTransaction" ADD CONSTRAINT "EncryptedPendingTransaction_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- Plaid import dedupe: per-user HMAC digest instead of global cleartext plaid id
ALTER TABLE "PlaidImportedTransaction" ADD COLUMN IF NOT EXISTS "plaidTransactionIdHash" TEXT;
UPDATE "PlaidImportedTransaction"
SET "plaidTransactionIdHash" = encode(sha256(("userId" || ':' || "plaidTransactionId")::bytea), 'hex')
WHERE "plaidTransactionIdHash" IS NULL AND "plaidTransactionId" IS NOT NULL;
ALTER TABLE "PlaidImportedTransaction" DROP CONSTRAINT IF EXISTS "PlaidImportedTransaction_plaidTransactionId_key";
ALTER TABLE "PlaidImportedTransaction" DROP COLUMN IF EXISTS "plaidTransactionId";
ALTER TABLE "PlaidImportedTransaction" ALTER COLUMN "plaidTransactionIdHash" SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS "PlaidImportedTransaction_userId_plaidTransactionIdHash_key" ON "PlaidImportedTransaction"("userId", "plaidTransactionIdHash");