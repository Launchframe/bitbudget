// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({
  auth: vi.fn(async () => ({ user: { id: "u1", email: "blocked@example.com" } })),
}))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
  },
}))

import { prisma } from "@/lib/db"
import { PUT } from "@/app/api/user/settings/route"
import { PRIVACY_TIER_FULL_E2EE } from "@/lib/privacy-tier"

describe("PUT /api/user/settings full E2EE disabled", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubEnv("NODE_ENV", "production")
    process.env.FULL_E2EE_ALLOWLIST_EMAILS = "other@example.com"
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: "standard",
      email: "blocked@example.com",
    } as never)
  })

  it("returns 400 with FULL_E2EE_DISABLED (not 403) when feature is off", async () => {
    const res = await PUT(
      new Request("http://localhost/api/user/settings", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: PRIVACY_TIER_FULL_E2EE }),
      }) as never,
    )
    expect(res.status).toBe(400)
    const body = (await res.json()) as { code?: string; error?: string }
    expect(body.code).toBe("FULL_E2EE_DISABLED")
    expect(body.error).toContain("Full E2EE is not enabled")
    expect(prisma.user.update).not.toHaveBeenCalled()
  })
})