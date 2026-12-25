/** Onboarding steps that must not be shown until privacy tier consent is recorded. */
export const ONBOARDING_STEPS_REQUIRING_PRIVACY_CONSENT = [
  "income",
  "envelopes",
  "allocations",
  "savings-game-plan",
  "import",
  "complete",
  "referral-bank",
] as const

export type OnboardingStepRequiringConsent =
  (typeof ONBOARDING_STEPS_REQUIRING_PRIVACY_CONSENT)[number]

export function onboardingStepRequiresPrivacyConsent(step: string): boolean {
  return (ONBOARDING_STEPS_REQUIRING_PRIVACY_CONSENT as readonly string[]).includes(step)
}

/** Redirect to privacy-consent when the user has not yet consented to a tier. */
export function clampOnboardingStepWithoutConsent(
  step: string,
  privacyTierConsentedAt: string | null | undefined,
): string {
  if (privacyTierConsentedAt) return step
  if (onboardingStepRequiresPrivacyConsent(step)) return "privacy-consent"
  return step
}

export function skipOnboardingTargetStep(
  privacyTierConsentedAt: string | null | undefined,
): "privacy-consent" | "complete" {
  return privacyTierConsentedAt ? "complete" : "privacy-consent"
}