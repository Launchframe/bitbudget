// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/cron-auth", () => ({
  cronAuthFailureResponse: vi.fn(() => null),
}))
vi.mock("@/lib/run-cron", () => ({
  runCron: vi.fn(async (_name: string, fn: () => Promise<unknown>) => {
    const { NextResponse } = await import("next/server")
    const result = await fn()
    return NextResponse.json(result)
  }),
}))

const { backfill } = vi.hoisted(() => ({
  backfill: vi.fn(),
}))

vi.mock("@/lib/connected-email-account-crypto", () => ({
  backfillPlaintextConnectedEmailTokens: backfill,
  decryptConnectedEmailTokensFromRow: vi.fn(() => ({
    accessToken: "token",
    refreshToken: null,
  })),
}))

vi.mock("@/lib/db", () => ({
  prisma: {
    approvedReceiptSender: { findMany: vi.fn().mockResolvedValue([{ id: "s1" }]) },
    connectedEmailAccount: {
      findMany: vi.fn().mockResolvedValue([]),
      update: vi.fn(),
    },
  },
}))

vi.mock("@/lib/subscription", () => ({
  requirePremiumOrTrial: vi.fn().mockResolvedValue(true),
}))

import { GET } from "@/app/api/cron/email-scan/route"

describe("email-scan cron", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    backfill.mockResolvedValue(0)
  })

  it("runs OAuth token backfill without failing when encryption key is unset", async () => {
    delete process.env.APP_DATA_ENCRYPTION_KEY
    backfill.mockResolvedValue(0)

    const res = await GET(
      new Request("http://localhost/api/cron/email-scan", {
        headers: { authorization: "Bearer test" },
      }) as never,
    )
    expect(res.status).toBe(200)
    expect(backfill).toHaveBeenCalled()
    const body = await res.json()
    expect(body.tokensBackfilled).toBe(0)
  })
})