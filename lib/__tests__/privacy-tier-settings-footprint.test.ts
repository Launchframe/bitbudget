// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({
  prisma: {
    transaction: { count: vi.fn() },
    pendingTransaction: { count: vi.fn() },
    encryptedTransaction: { count: vi.fn() },
    encryptedPendingTransaction: { count: vi.fn() },
  },
}))

import { prisma } from "@/lib/db"
import {
  assertPrivacyTierChangeAllowed,
  countUserTransactionFootprint,
  PrivacyTierMigrationRequiredError,
} from "@/lib/privacy-tier-change"

describe("countUserTransactionFootprint", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.transaction.count).mockResolvedValue(1)
    vi.mocked(prisma.pendingTransaction.count).mockResolvedValue(2)
    vi.mocked(prisma.encryptedTransaction.count).mockResolvedValue(3)
    vi.mocked(prisma.encryptedPendingTransaction.count).mockResolvedValue(0)
  })

  it("sums all four transaction tables", async () => {
    await expect(countUserTransactionFootprint("user_1")).resolves.toBe(6)
  })
})

describe("assertPrivacyTierChangeAllowed footprint", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.transaction.count).mockResolvedValue(0)
    vi.mocked(prisma.pendingTransaction.count).mockResolvedValue(0)
    vi.mocked(prisma.encryptedTransaction.count).mockResolvedValue(0)
    vi.mocked(prisma.encryptedPendingTransaction.count).mockResolvedValue(0)
  })

  it("blocks tier flip when only encryptedTransactions exist", async () => {
    vi.mocked(prisma.encryptedTransaction.count).mockResolvedValue(1)
    await expect(
      assertPrivacyTierChangeAllowed("user_1", "full_e2ee", "standard"),
    ).rejects.toThrow(PrivacyTierMigrationRequiredError)
  })
})