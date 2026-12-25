// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest"
import { render, screen } from "@testing-library/react"
import { OnboardingPrivacyTierCard } from "@/components/onboarding-privacy-tier-card"
import {
  PRIVACY_TIER_FULL_E2EE,
  PRIVACY_TIER_LABELS,
  PRIVACY_TIER_STANDARD,
} from "@/lib/privacy-tier"

vi.mock("@/lib/full-e2ee-feature-client", () => ({
  isFullE2eeFeatureEnabledClient: vi.fn(() => false),
}))

describe("OnboardingPrivacyTierCard feature gate", () => {
  it("hides Full E2EE option when feature flag from settings is off", () => {
    render(
      <OnboardingPrivacyTierCard
        value={PRIVACY_TIER_STANDARD}
        onChange={vi.fn()}
        fullE2eeFeatureEnabled={false}
      />,
    )
    expect(screen.queryByText(PRIVACY_TIER_LABELS[PRIVACY_TIER_FULL_E2EE].title)).toBeNull()
    expect(screen.getByText(PRIVACY_TIER_LABELS[PRIVACY_TIER_STANDARD].title)).toBeTruthy()
  })

  it("shows Full E2EE when feature flag from settings is on", () => {
    render(
      <OnboardingPrivacyTierCard
        value={PRIVACY_TIER_STANDARD}
        onChange={vi.fn()}
        fullE2eeFeatureEnabled
      />,
    )
    expect(screen.getByText(PRIVACY_TIER_LABELS[PRIVACY_TIER_FULL_E2EE].title)).toBeTruthy()
  })
})