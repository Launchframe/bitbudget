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
  PrivacyTierMigrationRequiredError,
} from "@/lib/privacy-tier-change"
import { PRIVACY_TIER_FULL_E2EE, PRIVACY_TIER_STANDARD } from "@/lib/privacy-tier"

describe("privacy tier switch guard", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.transaction.count).mockResolvedValue(0)
    vi.mocked(prisma.pendingTransaction.count).mockResolvedValue(0)
    vi.mocked(prisma.encryptedTransaction.count).mockResolvedValue(0)
    vi.mocked(prisma.encryptedPendingTransaction.count).mockResolvedValue(0)
  })

  it("allows tier unchanged", async () => {
    const next = await assertPrivacyTierChangeAllowed(
      "u1",
      PRIVACY_TIER_STANDARD,
      PRIVACY_TIER_STANDARD,
    )
    expect(next).toBe(PRIVACY_TIER_STANDARD)
  })

  it("rejects flip when user has any transaction footprint", async () => {
    vi.mocked(prisma.transaction.count).mockResolvedValue(2)
    await expect(
      assertPrivacyTierChangeAllowed("u1", PRIVACY_TIER_STANDARD, PRIVACY_TIER_FULL_E2EE),
    ).rejects.toThrow(PrivacyTierMigrationRequiredError)
  })
})