// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/billing-dev-simulate", () => ({
  isBillingDevSimulateEnabled: vi.fn(),
  applyDevPremiumTrialSimulation: vi.fn(),
}))
vi.mock("@/lib/db", () => ({
  prisma: { user: { update: vi.fn() } },
}))

import { auth } from "@/lib/auth"
import {
  applyDevPremiumTrialSimulation,
  isBillingDevSimulateEnabled,
} from "@/lib/billing-dev-simulate"
import { prisma } from "@/lib/db"
import { PREMIUM_PRICE_ANNUAL_USD, PREMIUM_PRICE_MONTHLY_USD } from "@/lib/constants"
import { POST } from "@/app/api/billing/checkout/route"

const userId = "user_checkout_1"

function postCheckout(plan?: unknown) {
  return new Request("http://localhost/api/billing/checkout", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(plan === undefined ? {} : { plan }),
  }) as never
}

describe("POST /api/billing/checkout (unit)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(isBillingDevSimulateEnabled).mockReturnValue(false)
  })

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never)
    const res = await POST(postCheckout("monthly"))
    expect(res.status).toBe(401)
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it("returns 400 for invalid JSON", async () => {
    const bad = new Request("http://localhost/api/billing/checkout", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "not-json",
    }) as never
    const res = await POST(bad)
    expect(res.status).toBe(400)
  })

  it("returns 400 when plan is missing or invalid", async () => {
    expect((await POST(postCheckout())).status).toBe(400)
    expect((await POST(postCheckout("weekly"))).status).toBe(400)
  })

  it("records premium interest in non-dev environments", async () => {
    vi.mocked(isBillingDevSimulateEnabled).mockReturnValue(false)
    vi.mocked(prisma.user.update).mockResolvedValue({} as never)
    const res = await POST(postCheckout("annual"))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.recorded).toBe(true)
    expect(json.plan).toBe("annual")
    expect(json.amountUsd).toBe(PREMIUM_PRICE_ANNUAL_USD)
    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: userId },
      data: { premiumInterestAt: expect.any(Date) },
    })
  })

  it("simulates trial in development when simulation succeeds", async () => {
    vi.mocked(isBillingDevSimulateEnabled).mockReturnValue(true)
    vi.mocked(applyDevPremiumTrialSimulation).mockResolvedValue({
      ok: true,
      simulated: true,
      premiumTrialUntil: "2026-07-01T00:00:00.000Z",
      effectiveTier: "premium-trial",
      message: "dev",
    })
    const res = await POST(postCheckout("monthly"))
    const json = await res.json()
    expect(json.simulated).toBe(true)
    expect(json.plan).toBe("monthly")
    expect(json.amountUsd).toBe(PREMIUM_PRICE_MONTHLY_USD)
    expect(applyDevPremiumTrialSimulation).toHaveBeenCalledWith(userId)
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it("returns already_premium reason without error when simulation declines", async () => {
    vi.mocked(isBillingDevSimulateEnabled).mockReturnValue(true)
    vi.mocked(applyDevPremiumTrialSimulation).mockResolvedValue({
      ok: false,
      reason: "already_premium",
      message: "already have premium",
    })
    const res = await POST(postCheckout("monthly"))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.simulated).toBe(false)
    expect(json.reason).toBe("already_premium")
  })
})