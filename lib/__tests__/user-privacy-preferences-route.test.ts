// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { update: vi.fn(), findUnique: vi.fn() },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { PATCH } from "@/app/api/user/privacy-preferences/route"

describe("PATCH /api/user/privacy-preferences", () => {
  const userId = "user_privacy_1"

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
  })

  it("rejects unauthenticated requests", async () => {
    vi.mocked(auth).mockResolvedValue(null as never)
    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: "standard" }),
      }) as never,
    )
    expect(res.status).toBe(401)
  })

  it("rejects invalid privacyTier values", async () => {
    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: "ultra_secret" }),
      }) as never,
    )
    expect(res.status).toBe(400)
    const body = await res.json()
    expect(body.error).toMatch(/privacyTier/i)
  })

  it("persists privacyTier, sets privacyTierConsentedAt, and returns ISO timestamp", async () => {
    const consentedAt = new Date("2026-12-25T10:00:00.000Z")
    vi.useFakeTimers()
    vi.setSystemTime(consentedAt)

    vi.mocked(prisma.user.update).mockResolvedValue({
      privacyTier: "full_e2ee",
      privacyTierConsentedAt: consentedAt,
      aiParsingEnabled: false,
    } as never)

    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: "full_e2ee" }),
      }) as never,
    )
    vi.useRealTimers()

    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.privacyTier).toBe("full_e2ee")
    expect(body.aiParsingEnabled).toBe(false)
    expect(body.privacyTierConsentedAt).toBe(consentedAt.toISOString())

    expect(prisma.user.update).toHaveBeenCalledWith({
      where: { id: userId },
      data: expect.objectContaining({
        privacyTier: "full_e2ee",
        privacyTierConsentedAt: consentedAt,
      }),
      select: expect.objectContaining({
        privacyTier: true,
        privacyTierConsentedAt: true,
        aiParsingEnabled: true,
      }),
    })
  })

  it("optionally updates aiParsingEnabled when provided", async () => {
    vi.mocked(prisma.user.update).mockResolvedValue({
      privacyTier: "standard",
      privacyTierConsentedAt: new Date(),
      aiParsingEnabled: true,
    } as never)

    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: "standard", aiParsingEnabled: true }),
      }) as never,
    )
    expect(res.status).toBe(200)
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ aiParsingEnabled: true }),
      }),
    )
  })

  it("rejects non-boolean aiParsingEnabled", async () => {
    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: "standard", aiParsingEnabled: "yes" }),
      }) as never,
    )
    expect(res.status).toBe(400)
  })
})