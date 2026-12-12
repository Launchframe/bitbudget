-- Pending co-signer refresh for lost-device recovery.
-- The live encrypted share stays in place until recovery commits.

ALTER TABLE "WalletCosigner" ADD COLUMN IF NOT EXISTS "repairState" BYTEA;
ALTER TABLE "WalletCosigner" ADD COLUMN IF NOT EXISTS "pendingShare" BYTEA;
ALTER TABLE "WalletCosigner" ADD COLUMN IF NOT EXISTS "pendingPublicPackage" BYTEA;
ALTER TABLE "WalletCosigner" ADD COLUMN IF NOT EXISTS "repairExpiresAt" TIMESTAMP(3);
