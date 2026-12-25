-- Two-tier privacy consent timestamp and optional AI parsing opt-in.
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "privacyTierConsentedAt" TIMESTAMP(3);
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "aiParsingEnabled" BOOLEAN NOT NULL DEFAULT false;