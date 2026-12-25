// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { REFERRER_MAX_GRATIS_REWARDS_PER_UTC_MONTH, utcMonthWindow } from "@/lib/referral-abuse"
import { computeReferrerPremiumGratisUntil } from "@/lib/referral-referrer-gratis"

const referralUpdateMany = vi.fn()
const referralCount = vi.fn()
const referralFindUnique = vi.fn()
const userFindUnique = vi.fn()
const userUpdate = vi.fn()
const queryRaw = vi.fn()

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: (fn: (tx: unknown) => Promise<void>) =>
      fn({
        referral: {
          findUnique: referralFindUnique,
          updateMany: referralUpdateMany,
          count: referralCount,
        },
        user: {
          findUnique: userFindUnique,
          update: userUpdate,
        },
        $queryRaw: queryRaw,
      }),
  },
}))

vi.mock("@/lib/notify", () => ({
  notifyReferralActivated: vi.fn().mockResolvedValue(undefined),
}))

import { activateReferral } from "@/lib/referral"

describe("activateReferral monthly gratis cap", () => {
  const now = new Date(Date.UTC(2026, 5, 15, 12, 0, 0))
  const referrerId = "referrer_1"
  const refereeUserId = "referee_new"

  beforeEach(() => {
    vi.clearAllMocks()
    referralFindUnique.mockResolvedValue({
      id: "ref_new",
      referrerId,
      refereeId: refereeUserId,
      status: "accepted",
      code: { type: "user" },
    })
    userFindUnique.mockResolvedValue({
      subscriptionTier: "free",
      premiumGratisUntil: null,
    })
    referralUpdateMany.mockResolvedValue({ count: 1 })
    queryRaw.mockResolvedValue([{ "?column?": 1 }])
    userUpdate.mockResolvedValue({})
  })

  function mockMonthlyCount(priorActivationsThisMonth: number, totalActivated: number) {
    referralCount.mockImplementation(async ({ where }: { where: Record<string, unknown> }) => {
      const idFilter = where.id as { not?: string } | undefined
      if (idFilter?.not === "ref_new") {
        return priorActivationsThisMonth
      }
      return totalActivated
    })
  }

  it("grants referrer reward on the 8th activation in a UTC month", async () => {
    mockMonthlyCount(
      REFERRER_MAX_GRATIS_REWARDS_PER_UTC_MONTH - 1,
      REFERRER_MAX_GRATIS_REWARDS_PER_UTC_MONTH,
    )

    await activateReferral(refereeUserId, now)

    const gratisUpdates = userUpdate.mock.calls.filter(
      (call) => call[0]?.where?.id === referrerId && call[0]?.data?.premiumGratisUntil,
    )
    expect(gratisUpdates.length).toBe(1)
    const expectedUntil = computeReferrerPremiumGratisUntil({
      subscriptionTier: "free",
      premiumGratisUntil: null,
      now,
      rewardMonths: 1,
    })
    expect(gratisUpdates[0]![0].data.premiumGratisUntil).toEqual(expectedUntil)
  })

  it("skips referrer reward on the 9th activation in a UTC month", async () => {
    mockMonthlyCount(
      REFERRER_MAX_GRATIS_REWARDS_PER_UTC_MONTH,
      REFERRER_MAX_GRATIS_REWARDS_PER_UTC_MONTH + 1,
    )

    await activateReferral(refereeUserId, now)

    const gratisUpdates = userUpdate.mock.calls.filter(
      (call) => call[0]?.where?.id === referrerId && call[0]?.data?.premiumGratisUntil,
    )
    expect(gratisUpdates.length).toBe(0)
  })

  it("uses UTC month window helpers for cap math", () => {
    const window = utcMonthWindow(now)
    expect(window.start.getUTCMonth()).toBe(5)
    expect(window.end.getUTCMonth()).toBe(6)
  })
})