// @vitest-environment node
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { NextRequest } from "next/server"

const { authMock, requirePremiumOrTrialMock, userFindUnique } = vi.hoisted(() => ({
  authMock: vi.fn(),
  requirePremiumOrTrialMock: vi.fn(),
  userFindUnique: vi.fn(),
}))

const parseReceiptTextMock = vi.hoisted(() => vi.fn())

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
vi.mock("@/lib/receipt-parser", () => ({
  parseReceiptText: (...args: unknown[]) => parseReceiptTextMock(...args),
}))

const extractReceiptPdfTextMock = vi.hoisted(() =>
  vi.fn().mockResolvedValue("Receipt total $12.00\nTest Merchant"),
)

vi.mock("@/lib/receipt-pdf-text", () => ({
  extractReceiptPdfText: (...args: unknown[]) => extractReceiptPdfTextMock(...args),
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

function pdfUpload(): NextRequest {
  const bytes = readFileSync(join(process.cwd(), "e2e/fixtures/minimal-receipt.pdf"))
  const form = new FormData()
  form.append("file", new Blob([bytes], { type: "application/pdf" }), "scan.pdf")
  return new NextRequest("http://localhost/api/receipts/scan", { method: "POST", body: form })
}

describe("POST /api/receipts/scan third-party AI opt-in", () => {
  let fetchSpy: ReturnType<typeof vi.fn>
  const envSnapshot = { ...process.env }

  beforeEach(() => {
    fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)
    authMock.mockResolvedValue({ user: { id: "user_scan" } })
    requirePremiumOrTrialMock.mockResolvedValue(true)
    delete process.env.E2E_TEST
    process.env.OPENAI_API_KEY = "test-openai-key"
    userFindUnique.mockImplementation(
      async (args: { select?: { thirdPartyAiReceiptParsingEnabled?: boolean } }) => {
        if (args.select?.thirdPartyAiReceiptParsingEnabled !== undefined) {
          return { thirdPartyAiReceiptParsingEnabled: false }
        }
        return null
      },
    )
    parseReceiptTextMock.mockResolvedValue({
      payee: "Local Cafe",
      amount: "9.50",
      date: "2026-04-01",
      extractionConfidence: 0.8,
      model: "gpt-4o-mini",
      processingMs: 10,
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    process.env = { ...envSnapshot }
    parseReceiptTextMock.mockReset()
  })

  it("returns 403 and does not call OpenAI when opt-in is off (JPEG)", async () => {
    const res = await receiptScanPost(jpegUpload())
    expect(res.status).toBe(403)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(parseReceiptTextMock).not.toHaveBeenCalled()
  })

  it("returns 403 on PDF receipt path when opt-in is off", async () => {
    const res = await receiptScanPost(pdfUpload())
    expect(res.status).toBe(403)
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(parseReceiptTextMock).not.toHaveBeenCalled()
  })

  it("allows E2E mock without opt-in or OpenAI", async () => {
    process.env.E2E_TEST = "true"
    process.env.VERCEL_ENV = "preview"
    expect(isE2eTestApiEnabled()).toBe(true)
  const res = await receiptScanPost(jpegUpload())
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.payee).toContain("Receipt Scan")
    expect(fetchSpy).not.toHaveBeenCalled()
    expect(parseReceiptTextMock).not.toHaveBeenCalled()
  })

  it("PDF receipt path uses parseReceiptText when opt-in is on (no fetch)", async () => {
    userFindUnique.mockImplementation(
      async (args: { select?: { thirdPartyAiReceiptParsingEnabled?: boolean } }) => {
        if (args.select?.thirdPartyAiReceiptParsingEnabled !== undefined) {
          return { thirdPartyAiReceiptParsingEnabled: true }
        }
        return null
      },
    )
    const res = await receiptScanPost(pdfUpload())
    expect(res.status).toBe(200)
    expect(parseReceiptTextMock).toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
  })

  it("JPEG path calls OpenAI fetch when opt-in is on", async () => {
    userFindUnique.mockImplementation(
      async (args: { select?: { thirdPartyAiReceiptParsingEnabled?: boolean } }) => {
        if (args.select?.thirdPartyAiReceiptParsingEnabled !== undefined) {
          return { thirdPartyAiReceiptParsingEnabled: true }
        }
        return null
      },
    )
    fetchSpy.mockResolvedValue({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: '{"payee":"Shop","amount":"3.00","date":"2026-01-01"}' } }],
      }),
    })
    const res = await receiptScanPost(jpegUpload())
    expect(res.status).toBe(200)
    expect(fetchSpy).toHaveBeenCalled()
    const url = String(fetchSpy.mock.calls[0]?.[0] ?? "")
    expect(url).toContain("openai.com")
  })
})