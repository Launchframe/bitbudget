// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest"
import {
  assertFullE2eeTierAllowedForUser,
  FullE2eeFeatureDisabledError,
  isFullE2eeFeatureEnabledForUser,
} from "@/lib/full-e2ee-feature"
import { PRIVACY_TIER_FULL_E2EE, PRIVACY_TIER_STANDARD } from "@/lib/privacy-tier"

const envSnapshot = { ...process.env }

afterEach(() => {
  process.env = { ...envSnapshot }
})

describe("full-e2ee feature gate", () => {
  it("allows full_e2ee in non-production without allowlist", () => {
    vi.stubEnv("NODE_ENV", "development")
    delete process.env.NEXT_PUBLIC_FULL_E2EE_ENABLED
    delete process.env.FULL_E2EE_ALLOWLIST_EMAILS
    expect(isFullE2eeFeatureEnabledForUser("any@example.com")).toBe(true)
    expect(() =>
      assertFullE2eeTierAllowedForUser("any@example.com", PRIVACY_TIER_FULL_E2EE),
    ).not.toThrow()
  })

  it("blocks full_e2ee in production for non-allowlisted email", () => {
    vi.stubEnv("NODE_ENV", "production")
    delete process.env.NEXT_PUBLIC_FULL_E2EE_ENABLED
    process.env.FULL_E2EE_ALLOWLIST_EMAILS = "allowed@example.com"
    expect(isFullE2eeFeatureEnabledForUser("blocked@example.com")).toBe(false)
    try {
      assertFullE2eeTierAllowedForUser("blocked@example.com", PRIVACY_TIER_FULL_E2EE)
      expect.fail("expected throw")
    } catch (e) {
      expect(e).toBeInstanceOf(FullE2eeFeatureDisabledError)
      expect((e as FullE2eeFeatureDisabledError).code).toBe("FULL_E2EE_DISABLED")
    }
    expect(() =>
      assertFullE2eeTierAllowedForUser("blocked@example.com", PRIVACY_TIER_STANDARD),
    ).not.toThrow()
  })

  it("allows allowlisted email in production", () => {
    vi.stubEnv("NODE_ENV", "production")
    process.env.FULL_E2EE_ALLOWLIST_EMAILS = "allowed@example.com"
    expect(isFullE2eeFeatureEnabledForUser("allowed@example.com")).toBe(true)
  })
})