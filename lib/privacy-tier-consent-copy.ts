import {
  PRIVACY_TIER_FULL_E2EE,
  PRIVACY_TIER_STANDARD,
  type PrivacyTier,
} from "@/lib/privacy-tier"

export const PRIVACY_TIER_CONSENT_OPTIONS: ReadonlyArray<{
  tier: PrivacyTier
  title: string
  subtitle: string
  tradeOff: string
}> = [
  {
    tier: PRIVACY_TIER_FULL_E2EE,
    title: "Full End-to-End Encrypted",
    subtitle: "Maximum Privacy",
    tradeOff:
      "All transaction names, notes, amounts, dates, tags, envelopes, and plans are encrypted on your device in isolated ciphertext-only tables with synthetic timestamps and random IDs. Reports, balances, and recurring entries run in your browser. Server-generated email digests and reports are disabled.",
  },
  {
    tier: PRIVACY_TIER_STANDARD,
    title: "Standard Privacy",
    subtitle: "Automated Convenience",
    tradeOff:
      "All names, notes, and financial plans are encrypted on your device. Amounts and dates remain readable by BitBudget servers so we can run automatic monthly rollovers, background recurring entries, and server reports for you.",
  },
]