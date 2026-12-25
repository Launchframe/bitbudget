// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({
  prisma: { user: { findUnique: vi.fn() } },
}))

import { prisma } from "@/lib/db"
import {
  privacyTierChangeBlockedResponse,
  transactionFootprintTotal,
} from "@/lib/privacy-tier-settings"

describe("transactionFootprintTotal", () => {
  it("sums all four transaction tables", () => {
    expect(
      transactionFootprintTotal({
        transactions: 0,
        pendingTransactions: 1,
        encryptedTransactions: 2,
        encryptedPendingTransactions: 3,
      }),
    ).toBe(6)
  })
})

describe("privacyTierChangeBlockedResponse", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("blocks tier flip when only encryptedTransactions exist", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: "full_e2ee",
      _count: {
        transactions: 0,
        pendingTransactions: 0,
        encryptedTransactions: 1,
        encryptedPendingTransactions: 0,
      },
    } as never)

    const res = await privacyTierChangeBlockedResponse("user_1", "standard")
    expect(res?.status).toBe(409)
  })
})