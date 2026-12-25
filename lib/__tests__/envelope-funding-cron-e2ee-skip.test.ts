// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { isBudgetAllocationDay } from "@/lib/budget-period"

vi.mock("@/lib/achievements", () => ({
  detectAchievementsForUser: vi.fn(async () => 0),
}))
vi.mock("@/lib/savings-goal-cron", () => ({
  closePreviousPeriodGoal: vi.fn(async () => false),
  openCurrentPeriodGoal: vi.fn(async () => false),
}))
vi.mock("@/lib/envelope-sweep", () => ({
  sweepDiscretionaryEnvelopesForUser: vi.fn(async () => 2),
}))
vi.mock("@/lib/envelope-funding", () => ({
  creditPaycheckToSavings: vi.fn(async () => 1),
  processMonthlyBudgetAllocations: vi.fn(async () => 4),
}))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findMany: vi.fn() },
  },
}))
vi.mock("@/lib/map-with-concurrency", () => ({
  mapWithConcurrency: async <T, R>(
    items: T[],
    _c: number,
    fn: (item: T) => Promise<R>,
  ) => Promise.all(items.map(fn)),
}))

import { creditPaycheckToSavings } from "@/lib/envelope-funding"
import { prisma } from "@/lib/db"
import { processEnvelopeFundingCron } from "@/lib/envelope-funding-cron"
import { PRIVACY_TIER_FULL_E2EE, PRIVACY_TIER_STANDARD } from "@/lib/privacy-tier"

describe("envelope-funding cron skips full_e2ee without aborting batch", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("processes standard users after skipping full_e2ee in the same run", async () => {
    const runDay = new Date(Date.UTC(2026, 4, 1, 12, 0, 0))
    expect(isBudgetAllocationDay(runDay)).toBe(true)

    vi.mocked(prisma.user.findMany).mockResolvedValue([
      {
        id: "e2ee-user",
        privacyTier: PRIVACY_TIER_FULL_E2EE,
        payCadence: "monthly",
        payDays: [1],
        payDayOfWeek: null,
        lastPaydayAt: null,
      },
      {
        id: "std-user",
        privacyTier: PRIVACY_TIER_STANDARD,
        payCadence: "monthly",
        payDays: [1],
        payDayOfWeek: null,
        lastPaydayAt: null,
      },
    ] as never)

    const result = await processEnvelopeFundingCron(runDay)

    expect(result.usersProcessed).toBe(2)
    expect(creditPaycheckToSavings).toHaveBeenCalledTimes(1)
    expect(creditPaycheckToSavings).toHaveBeenCalledWith("std-user", runDay)
    expect(result.allocationLegsCreated).toBe(4)
  })
})