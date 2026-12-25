import { addMonthsUtc } from "@/lib/referral"

/** Free-plan referrers cannot extend gratis premium past this many months from `now`. */
export const REFERRER_GRATIS_CAP_MONTHS_FREE = 3

/**
 * Compute referrer `premiumGratisUntil` after an activation, applying the free-tier cap.
 * Premium billing tier has no cap in code today (see referral program audit notes).
 */
export function computeReferrerPremiumGratisUntil(args: {
  subscriptionTier: string
  premiumGratisUntil: Date | null
  now: Date
  rewardMonths: number
}): Date {
  const base =
    args.premiumGratisUntil && args.premiumGratisUntil > args.now
      ? args.premiumGratisUntil
      : args.now
  let newUntil = addMonthsUtc(base, args.rewardMonths)
  if (args.subscriptionTier !== "premium") {
    const cap = addMonthsUtc(args.now, REFERRER_GRATIS_CAP_MONTHS_FREE)
    if (newUntil > cap) newUntil = cap
  }
  return newUntil
}