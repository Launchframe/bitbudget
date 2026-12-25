// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/subscription", () => ({
  requirePremiumOrTrial: vi.fn().mockResolvedValue(true),
  premiumForbiddenResponse: vi.fn(() => new Response(null, { status: 403 })),
}))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    envelope: { findMany: vi.fn().mockResolvedValue([]) },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { POST as voicePost } from "@/app/api/voice/parse/route"
import { POST as receiptPost } from "@/app/api/receipts/scan/route"

describe("AI parsing opt-in gate", () => {
  const userId = "user_ai_gate"

  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ aiParsingEnabled: false } as never)
  })

  it("returns 403 on voice parse when aiParsingEnabled is false", async () => {
    const res = await voicePost(
      new Request("http://localhost/api/voice/parse", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ transcript: "spent twenty dollars at coffee shop" }),
      }) as never,
    )
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/Optional AI receipt/i)
  })

  it("returns 403 on receipt scan multipart when aiParsingEnabled is false", async () => {
    const form = new FormData()
    const jpeg = new Uint8Array(16)
    jpeg[0] = 0xff
    jpeg[1] = 0xd8
    form.append("file", new File([jpeg], "x.jpg", { type: "image/jpeg" }))
    const res = await receiptPost(
      new Request("http://localhost/api/receipts/scan", {
        method: "POST",
        body: form,
      }) as never,
    )
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/Optional AI receipt/i)
  })
})