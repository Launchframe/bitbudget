// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    transaction: { count: vi.fn() },
    pendingTransaction: { count: vi.fn() },
    encryptedTransaction: { count: vi.fn() },
    encryptedPendingTransaction: { count: vi.fn() },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { PUT } from "@/app/api/user/settings/route"

describe("PUT /api/user/settings privacyTier", () => {
  const userId = "user_tier_settings"

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId, email: "user@example.com" } } as never)
    vi.mocked(prisma.transaction.count).mockResolvedValue(0)
    vi.mocked(prisma.pendingTransaction.count).mockResolvedValue(0)
    vi.mocked(prisma.encryptedTransaction.count).mockResolvedValue(0)
    vi.mocked(prisma.encryptedPendingTransaction.count).mockResolvedValue(0)
  })

  it("rejects tier flip when user has plaintext transactions", async () => {
    vi.mocked(prisma.transaction.count).mockResolvedValue(3)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: "standard",
      email: "user@example.com",
    } as never)

    const res = await PUT(
      new Request("http://localhost/api/user/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: "full_e2ee" }),
      }) as never,
    )
    expect(res.status).toBe(409)
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it("rejects full_e2ee → standard when user has encryptedTransactions only", async () => {
    vi.mocked(prisma.encryptedTransaction.count).mockResolvedValue(1)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: "full_e2ee",
      email: "user@example.com",
    } as never)

    const res = await PUT(
      new Request("http://localhost/api/user/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: "standard" }),
      }) as never,
    )
    expect(res.status).toBe(409)
    expect(prisma.user.update).not.toHaveBeenCalled()
  })
})