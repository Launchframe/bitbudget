-- Encrypted per-wallet budget routing (envelope, receive destination, explorer, gap).
-- Ciphertext is produced by the client privacy key. The server never decrypts it.

CREATE TABLE IF NOT EXISTS "WalletWatchBundle" (
    "walletId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "ciphertext" BYTEA NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "WalletWatchBundle_pkey" PRIMARY KEY ("walletId")
);

CREATE INDEX IF NOT EXISTS "WalletWatchBundle_userId_idx" ON "WalletWatchBundle"("userId");

DO $$
BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'WalletWatchBundle_walletId_fkey' AND conrelid = '"WalletWatchBundle"'::regclass) THEN
        ALTER TABLE "WalletWatchBundle" ADD CONSTRAINT "WalletWatchBundle_walletId_fkey" FOREIGN KEY ("walletId") REFERENCES "WalletAccount"("id") ON DELETE CASCADE ON UPDATE CASCADE;
    END IF;
END $$;
