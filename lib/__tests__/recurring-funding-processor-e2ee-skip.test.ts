// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/rebalance-envelopes", () => ({
  createRebalanceBatch: vi.fn(async () => 2),
}))

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    envelope: { findMany: vi.fn() },
    recurringFundingRule: {
      findMany: vi.fn(),
      update: vi.fn(),
    },
  },
}))

vi.mock("@/lib/envelope-funding", () => ({
  ensureSystemSavingsEnvelope: vi.fn(async () => ({ id: "sav-1" })),
}))

vi.mock("@/lib/envelope-balance-server", () => ({
  envelopeBalancesForMonthBatch: vi.fn(async () => new Map([["env-a", 50]])),
  monthKeyFromDate: vi.fn(() => "2026-06"),
  savingsEnvelopeBalanceAllTime: vi.fn(async () => 500),
}))

import { prisma } from "@/lib/db"
import { createRebalanceBatch } from "@/lib/rebalance-envelopes"
import { processAllRecurringFundingRules } from "@/lib/recurring-funding-processor"
import { PRIVACY_TIER_FULL_E2EE, PRIVACY_TIER_STANDARD } from "@/lib/privacy-tier"

describe("processAllRecurringFundingRules skips full_e2ee without aborting", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.recurringFundingRule.update).mockResolvedValue({} as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      monthlyIncome: 3000,
      publicKey: "pk",
    } as never)
    vi.mocked(prisma.envelope.findMany).mockResolvedValue([
      { id: "env-a", monthlyAllotment: 200, systemRole: null },
    ] as never)
  })

  it("skips due full_e2ee rule and still runs standard user's rule", async () => {
    const asOf = new Date(Date.UTC(2026, 5, 10, 12, 0, 0))
    vi.mocked(prisma.recurringFundingRule.findMany).mockResolvedValue([
      {
        id: "rule-e2ee",
        userId: "u-e2ee",
        kind: "rebalance",
        frequency: "monthly",
        distributionConfig: {
          mode: "independent",
          entries: [{ envelopeId: "env-a", deltaUsd: 25 }],
        },
        nextRunAt: asOf,
        user: { privacyTier: PRIVACY_TIER_FULL_E2EE },
      },
      {
        id: "rule-std",
        userId: "u-std",
        kind: "rebalance",
        frequency: "monthly",
        distributionConfig: {
          mode: "independent",
          entries: [{ envelopeId: "env-a", deltaUsd: 10 }],
        },
        nextRunAt: asOf,
        user: { privacyTier: PRIVACY_TIER_STANDARD },
      },
    ] as never)

    const result = await processAllRecurringFundingRules(asOf)

    expect(createRebalanceBatch).toHaveBeenCalledTimes(1)
    expect(createRebalanceBatch).toHaveBeenCalledWith(
      "u-std",
      expect.any(Array),
      "independent",
      expect.objectContaining({ periodKey: "recurring-funding-rule-std-2026-06-10" }),
    )
    expect(result.rulesProcessed).toBe(1)
    expect(result.legsCreated).toBe(2)
    expect(prisma.recurringFundingRule.update).toHaveBeenCalledTimes(1)
  })
})