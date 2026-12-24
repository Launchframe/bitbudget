import { createHmac } from "crypto"
import { afterEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/plaid", () => ({
  plaidClient: {
    webhookVerificationKeyGet: vi.fn(),
  },
}))

import { isPlaidE2eHmacVerificationEnabled, verifyPlaidWebhook } from "@/lib/plaid-webhook-verify"

describe("verifyPlaidWebhook", () => {
  const env = process.env

  afterEach(() => {
    process.env = env
    vi.clearAllMocks()
  })

  it("accepts HMAC when E2E HMAC mode is enabled", async () => {
    process.env = {
      ...env,
      VERCEL_ENV: "preview",
      E2E_TEST: "true",
      PLAID_WEBHOOK_SECRET: "test-secret",
    }
    expect(isPlaidE2eHmacVerificationEnabled()).toBe(true)
    const body = '{"webhook_type":"TRANSACTIONS"}'
    const sig = createHmac("sha256", "test-secret").update(body, "utf8").digest("hex")
    const out = await verifyPlaidWebhook(body, sig)
    expect(out).toEqual({ ok: true })
  })

  it("rejects HMAC on Vercel production even with E2E_TEST", async () => {
    process.env = {
      ...env,
      VERCEL_ENV: "production",
      E2E_TEST: "true",
      PLAID_WEBHOOK_SECRET: "test-secret",
    }
    expect(isPlaidE2eHmacVerificationEnabled()).toBe(false)
    const body = '{"webhook_type":"TRANSACTIONS"}'
    const sig = createHmac("sha256", "test-secret").update(body, "utf8").digest("hex")
    const out = await verifyPlaidWebhook(body, sig)
    expect(out.ok).toBe(false)
  })
})