// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { deleteMany: vi.fn(), findUnique: vi.fn(), update: vi.fn() },
    referral: { deleteMany: vi.fn() },
    referralCode: { updateMany: vi.fn() },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { POST as devSimulatePost } from "@/app/api/billing/dev-simulate-subscription/route"
import { POST as deleteUserPost } from "@/app/api/e2e/delete-user/route"
import { POST as resetReferralPost } from "@/app/api/e2e/reset-referral-seed/route"

const baseEnv = process.env

function setEnv(overrides: Record<string, string | undefined>) {
  process.env = { ...baseEnv, ...overrides }
}

describe("dev/e2e routes production guards (integration)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: "user_1" } } as never)
  })

  afterEach(() => {
    process.env = baseEnv
  })

  const productionCombos: Array<{ name: string; env: Record<string, string | undefined> }> = [
    {
      name: "VERCEL_ENV=production",
      env: {
        NODE_ENV: "production",
        VERCEL_ENV: "production",
        E2E_TEST: "true",
      },
    },
    {
      name: "NODE_ENV=production + E2E_TEST without Vercel (dev-simulate only)",
      env: {
        NODE_ENV: "production",
        VERCEL_ENV: undefined,
        E2E_TEST: "true",
      },
    },
    {
      name: "VERCEL_ENV=production with development NODE_ENV",
      env: {
        NODE_ENV: "development",
        VERCEL_ENV: "production",
        E2E_TEST: "true",
      },
    },
  ]

  describe("POST /api/billing/dev-simulate-subscription", () => {
    it.each(productionCombos.filter((c) => c.name !== "NODE_ENV=production + E2E_TEST without Vercel (dev-simulate only)"))(
      "returns 404 before auth ($name)",
      async ({ env }) => {
        setEnv(env)
        const res = await devSimulatePost()
        expect(res.status).toBe(404)
        expect(auth).not.toHaveBeenCalled()
        expect(prisma.user.findUnique).not.toHaveBeenCalled()
      },
    )

    it("returns 404 on next start even when E2E_TEST is set", async () => {
      setEnv({ NODE_ENV: "production", VERCEL_ENV: undefined, E2E_TEST: "true" })
      const res = await devSimulatePost()
      expect(res.status).toBe(404)
      expect(auth).not.toHaveBeenCalled()
    })
  })

  const e2eBlockedCombos = productionCombos.filter(
    (c) => c.name !== "NODE_ENV=production + E2E_TEST without Vercel (dev-simulate only)",
  )

  describe("POST /api/e2e/delete-user", () => {
    it.each([
      ...e2eBlockedCombos,
      {
        name: "VERCEL_ENV=production without E2E_TEST",
        env: { NODE_ENV: "production", VERCEL_ENV: "production", E2E_TEST: undefined },
      },
    ])("returns 404 before Prisma ($name)", async ({ env }) => {
      setEnv(env)
      const req = new Request("http://localhost/api/e2e/delete-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@bitbudget.test" }),
      })
      const res = await deleteUserPost(req as never)
      expect(res.status).toBe(404)
      expect(prisma.user.deleteMany).not.toHaveBeenCalled()
    })

    it("allows local Playwright (NODE_ENV=production, E2E_TEST, no Vercel prod)", async () => {
      setEnv({ NODE_ENV: "production", VERCEL_ENV: undefined, E2E_TEST: "true" })
      vi.mocked(prisma.user.deleteMany).mockResolvedValue({ count: 1 })
      const req = new Request("http://localhost/api/e2e/delete-user", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: "a@bitbudget.test" }),
      })
      const res = await deleteUserPost(req as never)
      expect(res.status).toBe(200)
      expect(prisma.user.deleteMany).toHaveBeenCalled()
    })
  })

  describe("POST /api/e2e/reset-referral-seed", () => {
    it.each(e2eBlockedCombos)("returns 404 before Prisma ($name)", async ({ env }) => {
      setEnv(env)
      const res = await resetReferralPost()
      expect(res.status).toBe(404)
      expect(prisma.referral.deleteMany).not.toHaveBeenCalled()
      expect(prisma.referralCode.updateMany).not.toHaveBeenCalled()
    })

    it("allows local Playwright (NODE_ENV=production, E2E_TEST)", async () => {
      setEnv({ NODE_ENV: "production", VERCEL_ENV: undefined, E2E_TEST: "true" })
      vi.mocked(prisma.referral.deleteMany).mockResolvedValue({ count: 0 })
      vi.mocked(prisma.referralCode.updateMany).mockResolvedValue({ count: 3 })
      const res = await resetReferralPost()
      expect(res.status).toBe(200)
      expect(prisma.referral.deleteMany).toHaveBeenCalled()
    })
  })
})