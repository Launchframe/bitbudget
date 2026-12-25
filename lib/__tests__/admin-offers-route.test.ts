// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    referralCode: {
      findMany: vi.fn(),
      findUnique: vi.fn(),
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
    referral: { findMany: vi.fn() },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { GET as listOffers, POST as createOffer } from "@/app/api/admin/offers/route"
import { PUT as updateOffer, DELETE as deleteOffer } from "@/app/api/admin/offers/[id]/route"
import { GET as offerStats } from "@/app/api/admin/offers/[id]/stats/route"

const adminSession = { user: { id: "admin_1", email: "a@example.com" } }
const userSession = { user: { id: "user_1", email: "u@example.com" } }

function jsonPost(url: string, body: unknown) {
  return new Request(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never
}

function jsonPut(url: string, body: unknown) {
  return new Request(url, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never
}

async function ctx(id: string) {
  return { params: Promise.resolve({ id }) }
}

describe("admin offers routes (unit)", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue(adminSession as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "admin_1", role: "admin" } as never)
  })

  it("rejects unauthenticated list with 401", async () => {
    vi.mocked(auth).mockResolvedValue(null as never)
    const res = await listOffers()
    expect(res.status).toBe(401)
    expect(prisma.referralCode.findMany).not.toHaveBeenCalled()
  })

  it("rejects non-admin list with 403", async () => {
    vi.mocked(auth).mockResolvedValue(userSession as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "user_1", role: "user" } as never)
    const res = await listOffers()
    expect(res.status).toBe(403)
  })

  it("lists offers for admin", async () => {
    const now = new Date()
    vi.mocked(prisma.referralCode.findMany).mockResolvedValue([
      {
        id: "off_1",
        code: "spring-offer",
        label: "Spring",
        maxUses: 10,
        usedCount: 1,
        visitCount: 5,
        startsAt: now,
        expiresAt: new Date(now.getTime() + 86400000),
        active: true,
        _count: { referrals: 2 },
      },
    ] as never)
    const res = await listOffers()
    expect(res.status).toBe(200)
    const rows = await res.json()
    expect(rows).toHaveLength(1)
    expect(rows[0].referralCount).toBe(2)
  })

  it("validates create payload", async () => {
    const bad = await createOffer(jsonPost("http://x", { code: "BAD CODE!!" }))
    expect(bad.status).toBe(400)
    expect(prisma.referralCode.create).not.toHaveBeenCalled()
  })

  it("creates offer with normalized slug", async () => {
    vi.mocked(prisma.referralCode.findUnique).mockResolvedValue(null)
    const starts = new Date().toISOString()
    const expires = new Date(Date.now() + 7 * 86400000).toISOString()
    vi.mocked(prisma.referralCode.create).mockResolvedValue({
      id: "off_new",
      code: "my-offer",
      label: "My offer",
      maxUses: 50,
      startsAt: new Date(starts),
      expiresAt: new Date(expires),
    } as never)
    const res = await createOffer(
      jsonPost("http://x", { code: "My-Offer", label: "My offer", maxUses: 50, startsAt: starts, expiresAt: expires }),
    )
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.code).toBe("my-offer")
  })

  it("rejects non-admin on POST/PATCH/DELETE/stats", async () => {
    vi.mocked(auth).mockResolvedValue(userSession as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ id: "user_1", role: "user" } as never)
    expect((await createOffer(jsonPost("http://x", { code: "x" }))).status).toBe(403)
    expect((await updateOffer(jsonPut("http://x", { active: false }), await ctx("id"))).status).toBe(403)
    expect((await deleteOffer(new Request("http://x", { method: "DELETE" }) as never, await ctx("id"))).status).toBe(403)
    expect((await offerStats(new Request("http://x") as never, await ctx("id"))).status).toBe(403)
  })
})