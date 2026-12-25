import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const authMock = vi.fn()
const requirePremiumOrTrialMock = vi.fn()
const userAllowsMock = vi.fn()

vi.mock("@/lib/auth", () => ({ auth: () => authMock() }))
vi.mock("@/lib/subscription", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/subscription")>()
  return {
    ...actual,
    requirePremiumOrTrial: (...args: unknown[]) => requirePremiumOrTrialMock(...args),
  }
})
vi.mock("@/lib/third-party-ai-policy", () => ({
  userAllowsThirdPartyAiReceiptParsing: (...args: unknown[]) => userAllowsMock(...args),
  THIRD_PARTY_AI_RECEIPT_BLOCKED_MESSAGE:
    "Third-party AI receipt parsing is disabled. Enable it in Settings → Integrations if you want BitBudget to send receipt images or text to OpenAI for extraction.",
}))

import { POST as receiptScanPost } from "@/app/api/receipts/scan/route"

function receiptScanPostWithFile(url: string): NextRequest {
  const bytes = new Uint8Array(12)
  bytes[0] = 0xff
  bytes[1] = 0xd8
  bytes[2] = 0xff
  bytes[3] = 0xe0
  const form = new FormData()
  const blob = new Blob([bytes], { type: "image/jpeg" })
  form.append("file", blob, "scan.jpg")
  return new NextRequest(url, { method: "POST", body: form })
}

describe("POST /api/receipts/scan third-party AI opt-in", () => {
  let fetchSpy: ReturnType<typeof vi.fn>

  beforeEach(() => {
    fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)
    authMock.mockResolvedValue({ user: { id: "user_scan" } })
    requirePremiumOrTrialMock.mockResolvedValue(true)
    process.env.OPENAI_API_KEY = "key-should-not-be-used-when-opt-in-off"
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.OPENAI_API_KEY
  })

  it("returns 403 and does not call OpenAI when opt-in is off", async () => {
    userAllowsMock.mockResolvedValue(false)
    const res = await receiptScanPost(
      receiptScanPostWithFile("http://localhost/api/receipts/scan"),
    )
    expect(res.status).toBe(403)
    const body = await res.json()
    expect(body.error).toMatch(/disabled/i)
    expect(fetchSpy).not.toHaveBeenCalled()
  })
})