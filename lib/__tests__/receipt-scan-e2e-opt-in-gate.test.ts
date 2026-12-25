// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { authMock, requirePremiumOrTrialMock, userFindUnique } = vi.hoisted(() => ({
  authMock: vi.fn(),
  requirePremiumOrTrialMock: vi.fn(),
  userFindUnique: vi.fn(),
}))

vi.mock("@/lib/auth", () => ({ auth: () => authMock() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: userFindUnique },
    envelope: { findUnique: vi.fn() },
  },
}))
vi.mock("@/lib/subscription", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/subscription")>()
  return {
    ...actual,
    requirePremiumOrTrial: (...args: unknown[]) => requirePremiumOrTrialMock(...args),
  }
})
vi.mock("@/lib/envelope-matcher", () => ({
  matchEnvelope: vi.fn().mockResolvedValue(null),
}))

import { POST as receiptScanPost } from "@/app/api/receipts/scan/route"
import { isE2eTestApiEnabled } from "@/lib/e2e-api-guard"

function jpegUpload(): NextRequest {
  const bytes = new Uint8Array(12)
  bytes[0] = 0xff
  bytes[1] = 0xd8
  bytes[2] = 0xff
  bytes[3] = 0xe0
  const form = new FormData()
  form.append("file", new Blob([bytes], { type: "image/jpeg" }), "scan.jpg")
  return new NextRequest("http://localhost/api/receipts/scan", { method: "POST", body: form })
}

describe("receipt scan E2E vs third-party AI opt-in", () => {
  const envSnapshot = { ...process.env }

  beforeEach(() => {
    authMock.mockResolvedValue({ user: { id: "user_e2e_scan" } })
    requirePremiumOrTrialMock.mockResolvedValue(true)
    userFindUnique.mockResolvedValue({ thirdPartyAiReceiptParsingEnabled: false })
  })

  afterEach(() => {
    process.env = { ...envSnapshot }
  })

  it("returns 403 when opted out and E2E_TEST is not enabled", async () => {
    delete process.env.E2E_TEST
    const res = await receiptScanPost(jpegUpload())
    expect(res.status).toBe(403)
  })

  it("returns 200 mock without opt-in when E2E_TEST is enabled", async () => {
    process.env.E2E_TEST = "true"
    process.env.VERCEL_ENV = "preview"
    expect(isE2eTestApiEnabled()).toBe(true)
    const res = await receiptScanPost(jpegUpload())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.type).toBe("receipt")
  })
})