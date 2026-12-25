// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn(), count: vi.fn() },
    referralCode: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      count: vi.fn(),
    },
    referral: { findMany: vi.fn() },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { GET as listOffers, POST as createOffer } from "@/app/api/admin/offers/route"
import { PUT as updateOffer, DELETE as deleteOffer } from "@/app/api/admin/offers/[id]/route"
import { GET as offerStats } from "@/app/api/admin/offers/[id]/stats/route"

const adminSession = { user: { id: "admin_1" } }

async function ctx(id: string) {
  return { params: Promise.resolve({ id }) }
}

describe("admin offers routes (integration)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue(adminSession as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "admin_1", role: "admin" } as never)
  })

  it("CRUD lifecycle: create, update, soft-delete", async () => {
    vi.mocked(prisma.referralCode.findUnique).mockResolvedValue(null)
    const startsAt = new Date("2026-01-01T00:00:00.000Z")
    const expiresAt = new Date("2026-06-01T00:00:00.000Z")
    vi.mocked(prisma.referralCode.create).mockResolvedValue({
      id: "offer_crud",
      code: "crud-offer",
      label: "CRUD",
      maxUses: 100,
      startsAt,
      expiresAt,
    } as never)

    const created = await createOffer(
      new Request("http://x", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: "crud-offer",
          label: "CRUD",
          maxUses: 100,
          startsAt: startsAt.toISOString(),
          expiresAt: expiresAt.toISOString(),
        }),
      }) as never,
    )
    expect(created.status).toBe(200)

    vi.mocked(prisma.referralCode.findFirst).mockResolvedValue({
      id: "offer_crud",
      code: "crud-offer",
      type: "offer",
      startsAt,
      expiresAt: new Date("2026-06-01T00:00:00.000Z"),
      active: true,
    } as never)
    vi.mocked(prisma.referralCode.update).mockResolvedValue({
      id: "offer_crud",
      code: "crud-offer",
      label: "Updated",
      maxUses: 200,
      startsAt,
      expiresAt: new Date("2026-12-01T00:00:00.000Z"),
      active: false,
    } as never)

    const updated = await updateOffer(
      new Request("http://x", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ label: "Updated", maxUses: 200, expiresAt: "2026-12-01T00:00:00.000Z", active: false }),
      }) as never,
      await ctx("offer_crud"),
    )
    expect(updated.status).toBe(200)
    const updatedJson = await updated.json()
    expect(updatedJson.active).toBe(false)

    const deleted = await deleteOffer(new Request("http://x", { method: "DELETE" }) as never, await ctx("offer_crud"))
    expect(deleted.status).toBe(200)
    expect(prisma.referralCode.update).toHaveBeenCalledWith({
      where: { id: "offer_crud" },
      data: { active: false },
    })
  })

  it("aggregates stats with activation median and k-factor", async () => {
    const accepted = new Date("2026-01-01T12:00:00.000Z")
    const activated = new Date("2026-01-02T12:00:00.000Z")
    vi.mocked(prisma.referralCode.findFirst).mockResolvedValue({
      id: "offer_stats",
      code: "stats-offer",
      label: "Stats",
      visitCount: 10,
      usedCount: 2,
      maxUses: 100,
    } as never)
    vi.mocked(prisma.referral.findMany).mockResolvedValue([
      {
        refereeId: "ref_1",
        status: "activated",
        acceptedAt: accepted,
        activatedAt: activated,
        referee: {
          id: "ref_1",
          name: "A",
          email: "a@bitbudget.test",
          nostrPubkey: null,
          createdAt: accepted,
          onboardingComplete: true,
          subscriptionTier: "free",
          premiumTrialUntil: null,
          referredByCodeId: "offer_stats",
          _count: { transactions: 3 },
        },
      },
      {
        refereeId: "ref_2",
        status: "pending",
        acceptedAt: accepted,
        activatedAt: null,
        referee: {
          id: "ref_2",
          name: "B",
          email: "b@bitbudget.test",
          nostrPubkey: null,
          createdAt: accepted,
          onboardingComplete: false,
          subscriptionTier: "free",
          premiumTrialUntil: null,
          referredByCodeId: "offer_stats",
          _count: { transactions: 0 },
        },
      },
    ] as never)
    vi.mocked(prisma.referralCode.count).mockResolvedValue(1)
    vi.mocked(prisma.user.count)
      .mockResolvedValueOnce(0)
      .mockResolvedValueOnce(1)

    const res = await offerStats(new Request("http://x") as never, await ctx("offer_stats"))
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.referralCount).toBe(2)
    expect(json.activatedCount).toBe(1)
    expect(json.medianTimeToActivationMs).toBe(86400000)
    expect(json.kFactor).toBe(0.5)
    expect(json.users).toHaveLength(2)
  })

  it("lists offers with expired flag", async () => {
    const past = new Date("2020-01-01T00:00:00.000Z")
    vi.mocked(prisma.referralCode.findMany).mockResolvedValue([
      {
        id: "old",
        code: "old-offer",
        label: null,
        maxUses: 1,
        usedCount: 0,
        visitCount: 0,
        startsAt: past,
        expiresAt: past,
        active: false,
        _count: { referrals: 0 },
      },
    ] as never)
    const res = await listOffers()
    const rows = await res.json()
    expect(rows[0].expired).toBe(true)
  })
})