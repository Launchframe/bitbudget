// @vitest-environment node
import { describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { userFindUnique, userUpdate } = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  userUpdate: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: userFindUnique,
      update: userUpdate,
    },
    referral: {
      findUnique: vi.fn().mockResolvedValue(null),
    },
  },
}))

vi.mock("@/lib/auth", () => ({
  auth: vi.fn().mockResolvedValue({ user: { id: "user_settings_ai" } }),
}))

vi.mock("@/lib/referral", () => ({
  canRedeemReferralInSettings: vi.fn().mockReturnValue(false),
  referralStatsForUser: vi.fn().mockResolvedValue({
    activeCode: null,
    lastCode: null,
    referralCount: 0,
    activatedCount: 0,
    premiumGratisUntil: null,
    premiumTrialUntil: null,
  }),
}))

vi.mock("@/lib/subscription", () => ({
  refereeTrialMonthsForReferrerSubscription: vi.fn().mockReturnValue(1),
  resolveEffectiveTier: vi.fn().mockReturnValue("premium"),
}))

vi.mock("@/lib/pay-cadence-server", () => ({
  assertPayCadencePersistable: vi.fn(),
  isDailyPayCadenceAllowed: vi.fn().mockReturnValue(false),
}))

vi.mock("@/lib/premium-renewal-server", () => ({
  resolvePremiumExpiredBannerForUser: vi.fn().mockResolvedValue(null),
  resolvePremiumRenewalPromptForUser: vi.fn().mockResolvedValue(null),
}))

import { GET, PUT } from "@/app/api/user/settings/route"
import { userAllowsThirdPartyAiReceiptParsing } from "@/lib/third-party-ai-policy"

const baseUserRow = {
  monthlyIncome: 0,
  payCadence: "monthly",
  payDays: [],
  payDayOfWeek: null,
  lastPaydayAt: null,
  estimatedAnnualIncome: null,
  sweepDefaultPolicy: "reset",
  sweepDefaultCapMultiplier: null,
  savingsExperience: "engaged",
  onboardingComplete: false,
  onboardingCompletedAt: null,
  createdAt: new Date("2026-01-01T00:00:00Z"),
  walkthroughCompleted: false,
  setupGuideSnoozedUntil: null,
  setupGuideDismissed: false,
  setupGuideShowOnDashboard: true,
  btcDisplayUnit: "sats",
  opportunityCostEnabled: false,
  thirdPartyAiReceiptParsingEnabled: false,
  nostrPubkey: null,
  encryptedPrivacyKey: null,
  privacyKeySalt: null,
  receiptInboxToken: null,
  name: null,
  email: "u@example.com",
  nostrDmEnabled: false,
  emailFeatureUpdates: true,
  emailFeedbackRequests: true,
  emailRecurringReminders: true,
  emailRenewalReminders: true,
  emailImportAlerts: true,
  subscriptionTier: "premium",
  role: "user",
  premiumGratisUntil: null,
  premiumTrialUntil: null,
  premiumMembershipUntil: null,
  _count: { transactions: 0 },
}

describe("thirdPartyAiReceiptParsingEnabled settings + policy", () => {
  it("GET exposes default-off opt-in", async () => {
    userFindUnique.mockResolvedValueOnce(baseUserRow)
    const res = await GET()
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.thirdPartyAiReceiptParsingEnabled).toBe(false)
  })

  it("PUT round-trips opt-in true and policy helper reads it", async () => {
    userUpdate.mockResolvedValueOnce({
      ...baseUserRow,
      thirdPartyAiReceiptParsingEnabled: true,
    })
    const putRes = await PUT(
      new NextRequest("http://localhost/api/user/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ thirdPartyAiReceiptParsingEnabled: true }),
      }),
    )
    expect(putRes.status).toBe(200)
    const putBody = await putRes.json()
    expect(putBody.thirdPartyAiReceiptParsingEnabled).toBe(true)

    userFindUnique.mockResolvedValueOnce({ thirdPartyAiReceiptParsingEnabled: true })
    await expect(userAllowsThirdPartyAiReceiptParsing("user_settings_ai")).resolves.toBe(true)
  })
})