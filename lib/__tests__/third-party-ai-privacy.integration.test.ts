import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const {
  authMock,
  requirePremiumOrTrialMock,
  prismaMock,
  matchEnvelopeMock,
  routeTransactionMock,
} = vi.hoisted(() => ({
  authMock: vi.fn(),
  requirePremiumOrTrialMock: vi.fn(),
  prismaMock: {
    envelope: { findMany: vi.fn() },
    user: { findUnique: vi.fn() },
  },
  matchEnvelopeMock: vi.fn(),
  routeTransactionMock: vi.fn(),
}))

vi.mock("@/lib/auth", () => ({ auth: () => authMock() }))
vi.mock("@/lib/db", () => ({ prisma: prismaMock }))
vi.mock("@/lib/subscription", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/subscription")>()
  return {
    ...actual,
    requirePremiumOrTrial: (...args: unknown[]) => requirePremiumOrTrialMock(...args),
    assertPremiumTrialInboxAllowed: vi.fn().mockResolvedValue({ ok: true }),
  }
})
vi.mock("@/lib/envelope-matcher", () => ({
  matchEnvelope: (...args: unknown[]) => matchEnvelopeMock(...args),
}))
vi.mock("@/lib/confidence-router", () => ({
  routeTransaction: (...args: unknown[]) => routeTransactionMock(...args),
}))
vi.mock("@/lib/notification-ingest-idempotency", () => ({
  normalizeIdempotencyKey: vi.fn((raw: string | null | undefined) => raw?.trim() || null),
  notificationIngestAlreadySeen: vi.fn().mockResolvedValue(false),
  claimNotificationIngestIdempotency: vi.fn().mockResolvedValue("claimed"),
  releaseNotificationIngestIdempotency: vi.fn().mockResolvedValue(undefined),
}))

import { POST as voiceParsePost } from "@/app/api/voice/parse/route"
import { POST as smsWebhookPost } from "@/app/api/webhooks/sms/route"
import { ingestNotificationAlert } from "@/lib/notification-ingest"
import {
  THIRD_PARTY_AI_RECEIPT_BLOCKED_MESSAGE,
  userAllowsThirdPartyAiReceiptParsing,
} from "@/lib/third-party-ai-policy"

describe("Third-party AI privacy integration", () => {
  let fetchSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)
    delete process.env.OPENAI_API_KEY
    authMock.mockResolvedValue({ user: { id: "user_privacy" } })
    requirePremiumOrTrialMock.mockResolvedValue(true)
    prismaMock.envelope.findMany.mockResolvedValue([{ id: "env1", name: "Groceries" }])
    matchEnvelopeMock.mockResolvedValue(null)
    routeTransactionMock.mockResolvedValue({ route: "pending", id: "pend_local" })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it("POST /api/voice/parse never calls fetch and does not need OPENAI_API_KEY", async () => {
    const req = new NextRequest("http://localhost/api/voice/parse", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        transcript: "Target run 23.40 dollars yesterday",
        today: "2026-09-10",
      }),
    })
    const res = await voiceParsePost(req)
    expect(res.status).toBe(200)
    const json = await res.json()
    expect(json.amount).toBe(23.4)
    expect(json.payee.toLowerCase()).toMatch(/target/)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("SMS webhook parses locally without fetch", async () => {
    const form = new FormData()
    form.append("Body", "Debit $4.25 at CORNER STORE on 09/09/2026")
    form.append("From", "+15551234567")
    const req = new NextRequest("http://localhost/api/webhooks/sms", {
      method: "POST",
      body: form,
    })
    const res = await smsWebhookPost(req)
    expect(res.status).toBe(200)
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("notification ingest parses bank alerts locally without fetch", async () => {
    const out = await ingestNotificationAlert("user_privacy", {
      text: "Card purchase $9.99 at PET SUPPLY on 11/01/2026",
    })
    expect(out).toEqual({ ok: true, route: "pending", id: "pend_local" })
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})

describe("Receipt third-party AI opt-in", () => {
  beforeEach(() => {
    prismaMock.user.findUnique.mockReset()
  })

  it("defaults to blocked unless user opted in", async () => {
    prismaMock.user.findUnique.mockResolvedValue({ thirdPartyAiReceiptParsingEnabled: false })
    await expect(userAllowsThirdPartyAiReceiptParsing("u1")).resolves.toBe(false)
    prismaMock.user.findUnique.mockResolvedValue({ thirdPartyAiReceiptParsingEnabled: true })
    await expect(userAllowsThirdPartyAiReceiptParsing("u1")).resolves.toBe(true)
  })

  it("exposes a stable blocked message for API responses", () => {
    expect(THIRD_PARTY_AI_RECEIPT_BLOCKED_MESSAGE).toMatch(/disabled/i)
    expect(THIRD_PARTY_AI_RECEIPT_BLOCKED_MESSAGE).toMatch(/OpenAI/i)
  })
})