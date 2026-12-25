// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    envelope: { findMany: vi.fn() },
    $transaction: vi.fn(),
  },
}))

import { prisma } from "@/lib/db"
import { createRetroMissedPaycheckBatch } from "@/lib/envelope-funding"
import { PRIVACY_TIER_FULL_E2EE } from "@/lib/privacy-tier"

describe("createRetroMissedPaycheckBatch vs full_e2ee", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("does not create plaintext Transaction rows for full_e2ee users", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: PRIVACY_TIER_FULL_E2EE,
    } as never)

    const result = await createRetroMissedPaycheckBatch("user-e2ee")
    expect(result.ok).toBe(false)
    expect(prisma.$transaction).not.toHaveBeenCalled()
    expect(prisma.envelope.findMany).not.toHaveBeenCalled()
  })
})