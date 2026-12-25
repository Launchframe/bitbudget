/**
 * Referral abuse heuristics (deterministic, testable). Not a substitute for fraud review.
 */

export const MAX_REFERRAL_CODE_INPUT_LENGTH = 64

/** Max referrer gratis extensions earned via activated referrals per UTC calendar month. */
export const REFERRER_MAX_GRATIS_REWARDS_PER_UTC_MONTH = 8

export function utcMonthWindow(now: Date): { start: Date; end: Date } {
  const y = now.getUTCFullYear()
  const m = now.getUTCMonth()
  return {
    start: new Date(Date.UTC(y, m, 1, 0, 0, 0, 0)),
    end: new Date(Date.UTC(y, m + 1, 1, 0, 0, 0, 0)),
  }
}

/**
 * Normalize email for duplicate-account detection (Gmail +aliases and dots).
 * Returns null when either address is missing or not an email sign-in pair.
 */
export function normalizeEmailForReferralIdentity(email: string): string | null {
  const trimmed = email.trim().toLowerCase()
  const at = trimmed.lastIndexOf("@")
  if (at <= 0 || at === trimmed.length - 1) return null
  let local = trimmed.slice(0, at)
  const domain = trimmed.slice(at + 1)
  if (domain === "gmail.com" || domain === "googlemail.com") {
    const plus = local.indexOf("+")
    if (plus >= 0) local = local.slice(0, plus)
    local = local.replace(/\./g, "")
    return `${local}@gmail.com`
  }
  return trimmed
}

export function referralIdentityCollision(
  referrer: { email: string | null; nostrPubkey: string | null },
  referee: { email: string | null; nostrPubkey: string | null },
): boolean {
  if (referrer.nostrPubkey && referee.nostrPubkey) {
    if (referrer.nostrPubkey.toLowerCase() === referee.nostrPubkey.toLowerCase()) return true
  }
  if (referrer.email && referee.email) {
    const a = normalizeEmailForReferralIdentity(referrer.email)
    const b = normalizeEmailForReferralIdentity(referee.email)
    if (a && b && a === b) return true
  }
  return false
}

export function clampReferralCodeInput(raw: string): string {
  return raw.trim().slice(0, MAX_REFERRAL_CODE_INPUT_LENGTH)
}