// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { update: vi.fn(), findUnique: vi.fn() },
    transaction: { count: vi.fn() },
    pendingTransaction: { count: vi.fn() },
    encryptedTransaction: { count: vi.fn() },
    encryptedPendingTransaction: { count: vi.fn() },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { PATCH } from "@/app/api/user/privacy-preferences/route"

const envSnapshot = { ...process.env }

describe("PATCH /api/user/privacy-preferences", () => {
  const userId = "user_privacy_1"

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({
      user: { id: userId, email: "user@example.com" },
    } as never)
    vi.mocked(prisma.transaction.count).mockResolvedValue(0)
    vi.mocked(prisma.pendingTransaction.count).mockResolvedValue(0)
    vi.mocked(prisma.encryptedTransaction.count).mockResolvedValue(0)
    vi.mocked(prisma.encryptedPendingTransaction.count).mockResolvedValue(0)
  })

  afterEach(() => {
    process.env = { ...envSnapshot }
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

  it("returns 403 when Full E2EE is disabled for non-allowlisted user in production", async () => {
    vi.stubEnv("NODE_ENV", "production")
    delete process.env.NEXT_PUBLIC_FULL_E2EE_ENABLED
    process.env.FULL_E2EE_ALLOWLIST_EMAILS = "allowed@example.com"
    vi.mocked(auth).mockResolvedValue({
      user: { id: userId, email: "blocked@example.com" },
    } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: "standard",
      email: "blocked@example.com",
    } as never)

    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: "full_e2ee" }),
      }) as never,
    )
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.code).toBe("FULL_E2EE_FEATURE_DISABLED")
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it("returns 409 when changing privacyTier with any transaction footprint", async () => {
    vi.mocked(prisma.encryptedPendingTransaction.count).mockResolvedValue(1)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: "standard",
      email: "user@example.com",
    } as never)

    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ privacyTier: "full_e2ee" }),
      }) as never,
    )
    expect(res.status).toBe(409)
    expect(prisma.user.update).not.toHaveBeenCalled()
  })

  it("persists privacyTier, sets privacyTierConsentedAt, and returns ISO timestamp", async () => {
    const consentedAt = new Date("2026-12-25T10:00:00.000Z")
    vi.useFakeTimers()
    vi.setSystemTime(consentedAt)

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      privacyTier: "standard",
      email: "user@example.com",
    } as never)

    vi.mocked(prisma.user.update).mockResolvedValue({
      privacyTier: "full_e2ee",
      privacyTierConsentedAt: consentedAt,
      thirdPartyAiReceiptParsingEnabled: false,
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
    expect(body.thirdPartyAiReceiptParsingEnabled).toBe(false)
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
        thirdPartyAiReceiptParsingEnabled: true,
      }),
    })
  })

  it("optionally updates thirdPartyAiReceiptParsingEnabled when provided", async () => {
    vi.mocked(prisma.user.update).mockResolvedValue({
      privacyTier: "standard",
      privacyTierConsentedAt: new Date(),
      thirdPartyAiReceiptParsingEnabled: true,
    } as never)

    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ thirdPartyAiReceiptParsingEnabled: true }),
      }) as never,
    )
    expect(res.status).toBe(200)
    expect(prisma.user.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ thirdPartyAiReceiptParsingEnabled: true }),
      }),
    )
  })

  it("rejects non-boolean thirdPartyAiReceiptParsingEnabled", async () => {
    const res = await PATCH(
      new Request("http://localhost/api/user/privacy-preferences", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ thirdPartyAiReceiptParsingEnabled: "yes" }),
      }) as never,
    )
    expect(res.status).toBe(400)
  })
})