-- Privacy tier consent + unified third-party AI receipt opt-in (PR #205 column name).
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "privacyTierConsentedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "thirdPartyAiReceiptParsingEnabled" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "User" DROP COLUMN IF EXISTS "aiParsingEnabled";