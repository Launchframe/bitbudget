// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { userFindFirst, userFindUnique, parseReceiptTextMock } = vi.hoisted(() => ({
  userFindFirst: vi.fn(),
  userFindUnique: vi.fn(),
  parseReceiptTextMock: vi.fn(),
}))

vi.mock("@/lib/db", () => ({
  prisma: {
    user: {
      findFirst: userFindFirst,
      findUnique: userFindUnique,
    },
    pendingSenderReview: { findFirst: vi.fn(), create: vi.fn(), update: vi.fn() },
    approvedReceiptSender: { findFirst: vi.fn().mockResolvedValue(null) },
  },
}))

vi.mock("@/lib/subscription", () => ({
  requirePremiumOrTrial: vi.fn().mockResolvedValue(true),
  assertPremiumTrialInboxAllowed: vi.fn().mockResolvedValue({ ok: true }),
}))

vi.mock("@/lib/sendgrid-inbound-verify", () => ({
  getSendGridInboundHeaders: vi.fn(),
  isSendGridWebhookTimestampFresh: vi.fn(),
  verifySendGridInboundWebhook: vi.fn(),
  parseMultipartFormFieldsWithFiles: vi.fn().mockResolvedValue({
    fields: {
      from: "sender@merchant.com",
      text: "Receipt total $14.00\nCoffee Shop",
      subject: "Receipt",
    },
    files: [],
  }),
}))

vi.mock("@/lib/receipt-parser", () => ({
  parseReceiptText: (...args: unknown[]) => parseReceiptTextMock(...args),
}))

vi.mock("@/lib/envelope-matcher", () => ({
  matchEnvelope: vi.fn().mockResolvedValue(null),
}))

vi.mock("@/lib/confidence-router", () => ({
  routeTransaction: vi.fn().mockResolvedValue({ route: "pending", id: "p1" }),
  MAX_CONFIDENCE_WITHOUT_TOKEN: 0.5,
}))

import { POST as inboundEmailPost } from "@/app/api/webhooks/inbound-email/route"

describe("POST /api/webhooks/inbound-email third-party AI opt-in", () => {
  let fetchSpy: ReturnType<typeof vi.fn>
  const prevKey = process.env.SENDGRID_INBOUND_WEBHOOK_PUBLIC_KEY

  beforeEach(() => {
    fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)
    delete process.env.SENDGRID_INBOUND_WEBHOOK_PUBLIC_KEY
    vi.stubEnv("NODE_ENV", "test")
    userFindFirst.mockResolvedValue({ id: "user_inbound", email: "sender@merchant.com" })
    userFindUnique.mockImplementation(async (args: { select?: { thirdPartyAiReceiptParsingEnabled?: boolean } }) => {
      if (args.select?.thirdPartyAiReceiptParsingEnabled !== undefined) {
        return { thirdPartyAiReceiptParsingEnabled: false }
      }
      return null
    })
    parseReceiptTextMock.mockReset()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
    if (prevKey !== undefined) process.env.SENDGRID_INBOUND_WEBHOOK_PUBLIC_KEY = prevKey
    else delete process.env.SENDGRID_INBOUND_WEBHOOK_PUBLIC_KEY
  })

  it("returns 403 and never calls parseReceiptText when opt-in is off", async () => {
    const req = new NextRequest("http://localhost/api/webhooks/inbound-email", {
      method: "POST",
      headers: { "content-type": "multipart/form-data; boundary=----bb" },
      body: "------bb--",
    })
    const res = await inboundEmailPost(req)
    expect(res.status).toBe(403)
    expect(parseReceiptTextMock).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})