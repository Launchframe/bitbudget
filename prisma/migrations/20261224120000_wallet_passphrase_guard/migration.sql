-- Per-wallet spending-passphrase rate limiting and share-C repair verification marker.
ALTER TABLE "WalletCosigner"
  ADD COLUMN IF NOT EXISTS "repairShareCVerifiedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "passphraseFailCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS "passphraseLockedUntil" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "passphraseWindowStart" TIMESTAMP(3);