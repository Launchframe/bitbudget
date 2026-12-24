import { describe, expect, it } from "vitest"
import { computeReferrerPremiumGratisUntil } from "@/lib/referral-referrer-gratis"

describe("computeReferrerPremiumGratisUntil", () => {
  const now = new Date(Date.UTC(2026, 0, 10, 0, 0, 0))

  it("caps free-tier gratIs at three months from now", () => {
    const existing = new Date(Date.UTC(2026, 2, 1, 0, 0, 0))
    const until = computeReferrerPremiumGratisUntil({
      subscriptionTier: "free",
      premiumGratisUntil: existing,
      now,
      rewardMonths: 3,
    })
    const cap = new Date(Date.UTC(2026, 3, 10, 0, 0, 0))
    expect(until.getTime()).toBe(cap.getTime())
  })

  it("does not cap paid premium billing tier in code", () => {
    const until = computeReferrerPremiumGratisUntil({
      subscriptionTier: "premium",
      premiumGratisUntil: null,
      now,
      rewardMonths: 3,
    })
    expect(until.getUTCMonth()).toBe(3)
    expect(until.getUTCDate()).toBe(10)
  })
})