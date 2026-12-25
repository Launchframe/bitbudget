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
      "Payees and notes are encrypted on your device. Amounts, dates, and envelope assignments remain server-readable so reports, reminders, and recurring automation can run on our servers.",
  },
  [PRIVACY_TIER_FULL_E2EE]: {
    title: "Full end-to-end encryption",
    summary:
      "Transaction payees, notes, amounts, and dates are encrypted on your device before sync. The server stores only ciphertext and envelope links. Monthly balances, filtering, and Plaid import review happen on your device. Server reminders and date-based cron jobs are disabled for transaction activity.",
  },
}