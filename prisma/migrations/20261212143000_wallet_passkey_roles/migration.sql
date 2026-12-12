-- A second passkey (backup) and a replaceable platform passkey.
-- Revoked rows stay so a signature counter cannot be reused. One active row per role.

ALTER TABLE "WalletCredential" ADD COLUMN IF NOT EXISTS "role" TEXT NOT NULL DEFAULT 'platform';
ALTER TABLE "WalletCredential" ADD COLUMN IF NOT EXISTS "degraded" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "WalletCredential" ADD COLUMN IF NOT EXISTS "revokedAt" TIMESTAMP(3);

DROP INDEX IF EXISTS "WalletCredential_userId_rpId_key";

CREATE UNIQUE INDEX IF NOT EXISTS "WalletCredential_userId_rpId_role_active_key"
    ON "WalletCredential"("userId", "rpId", "role")
    WHERE "revokedAt" IS NULL;
