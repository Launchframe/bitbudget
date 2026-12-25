// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { PUT } from "@/app/api/user/settings/route"

describe("PUT /api/user/settings privacyTier", () => {
  const userId = "user_tier_settings"

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
  })

  it("rejects tier flip when user has transactions (no silent consent stamp)", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: "standard",
      privacyTierConsentedAt: new Date("2026-01-01"),
      _count: { transactions: 3 },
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
})