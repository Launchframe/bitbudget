// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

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
import { POST } from "@/app/api/billing/checkout/route"

const userId = "user_integration_1"
const env = process.env

function postCheckout(plan: "monthly" | "annual") {
  return new Request("http://localhost/api/billing/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ plan }),
  }) as never
}

describe("POST /api/billing/checkout (integration)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...env, NODE_ENV: "development", VERCEL_ENV: undefined }
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      subscriptionTier: "free",
      premiumGratisUntil: null,
      premiumTrialUntil: null,
      premiumMembershipUntil: null,
    } as never)
    vi.mocked(prisma.user.update).mockImplementation(async ({ data }) => ({
      id: userId,
      ...data,
    }) as never)
  })

  afterEach(() => {
    process.env = env
  })

  it("provisions premium trial for monthly plan in dev simulation mode", async () => {
    const res = await POST(postCheckout("monthly"))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.simulated).toBe(true)
    expect(json.plan).toBe("monthly")
    expect(json.premiumTrialUntil).toBeTruthy()
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: userId },
      data: { premiumTrialUntil: expect.any(Date) },
    })
  })

  it("provisions premium trial for annual plan selection", async () => {
    const res = await POST(postCheckout("annual"))
    const json = await res.json()
    expect(json.simulated).toBe(true)
    expect(json.plan).toBe("annual")
  })
})