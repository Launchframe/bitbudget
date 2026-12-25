/**
 * Tiered privacy model for onboarding and settings (POC).
 */

export const PRIVACY_TIER_STANDARD = "standard" as const
export const PRIVACY_TIER_FULL_E2EE = "full_e2ee" as const

export type PrivacyTier =
  | typeof PRIVACY_TIER_STANDARD
  | typeof PRIVACY_TIER_FULL_E2EE

export const PRIVACY_TIERS: readonly PrivacyTier[] = [
  PRIVACY_TIER_STANDARD,
  PRIVACY_TIER_FULL_E2EE,
]

export function isPrivacyTier(value: unknown): value is PrivacyTier {
  return value === PRIVACY_TIER_STANDARD || value === PRIVACY_TIER_FULL_E2EE
}

export function userUsesFullE2eeTransactions(privacyTier: string | null | undefined): boolean {
  return privacyTier === PRIVACY_TIER_FULL_E2EE
}

export const PRIVACY_TIER_LABELS: Record<
  PrivacyTier,
  { title: string; summary: string }
> = {
  [PRIVACY_TIER_STANDARD]: {
    title: "Standard",
    summary:
      "All names (payees, envelopes, tags, aliases, shortcuts), notes, and financial plans are encrypted on your device. Amounts and dates stay server-readable so reports, reminders, and recurring automation can run on our servers.",
  },
  [PRIVACY_TIER_FULL_E2EE]: {
    title: "Full end-to-end encryption",
    summary:
      "Names, notes, amounts, and dates are encrypted on your device before sync. Plaid bank sync processes transactions in transit only and never stores Plaid cleartext on disk. Monthly balances and import review happen on your device.",
  },
}