import { describe, expect, it } from "vitest"
import {
  clampOnboardingStepWithoutConsent,
  skipOnboardingTargetStep,
} from "@/lib/onboarding-privacy-consent"

describe("onboarding privacy consent clamps", () => {
  it("blocks skip-to-complete when privacyTierConsentedAt is null", () => {
    expect(skipOnboardingTargetStep(null)).toBe("privacy-consent")
    expect(skipOnboardingTargetStep(undefined)).toBe("privacy-consent")
  })

  it("allows skip-to-complete when consent timestamp exists", () => {
    expect(skipOnboardingTargetStep("2026-12-25T00:00:00.000Z")).toBe("complete")
  })

  it("clamps restored sessionStorage steps past privacy-consent", () => {
    expect(clampOnboardingStepWithoutConsent("income", null)).toBe("privacy-consent")
    expect(clampOnboardingStepWithoutConsent("complete", null)).toBe("privacy-consent")
    expect(clampOnboardingStepWithoutConsent("referral-bank", null)).toBe("privacy-consent")
  })

  it("leaves security and privacy-consent unchanged when not consented", () => {
    expect(clampOnboardingStepWithoutConsent("security", null)).toBe("security")
    expect(clampOnboardingStepWithoutConsent("privacy-consent", null)).toBe("privacy-consent")
  })

  it("does not clamp when consent exists", () => {
    expect(clampOnboardingStepWithoutConsent("complete", "2026-12-25T00:00:00.000Z")).toBe("complete")
    expect(clampOnboardingStepWithoutConsent("referral-bank", "2026-12-25T00:00:00.000Z")).toBe(
      "referral-bank",
    )
  })
})