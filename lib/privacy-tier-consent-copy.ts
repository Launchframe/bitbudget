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
      "Payees, notes, amounts, and dates are stored in encrypted transaction payload records the server cannot read. Envelope names and budget settings remain server-readable so the app can sync structure. Reports, balances, and recurring automation run in your browser. Server-generated transaction email digests are disabled.",
  },
  {
    tier: PRIVACY_TIER_STANDARD,
    title: "Standard Privacy",
    subtitle: "Automated Convenience",
    tradeOff:
      "Payees, notes, and encrypted financial plans stay client-encrypted. Amounts and dates remain readable by BitBudget servers so we can run automatic monthly rollovers, background recurring entries, and server reports for you.",
  },
]