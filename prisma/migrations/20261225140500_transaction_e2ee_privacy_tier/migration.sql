-- Full-E2EE transaction payloads + user privacy tier (POC)
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "privacyTier" TEXT NOT NULL DEFAULT 'standard';

ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "encryptedPayload" TEXT;
ALTER TABLE "Transaction" ADD COLUMN IF NOT EXISTS "encryptionVersion" INTEGER NOT NULL DEFAULT 0;