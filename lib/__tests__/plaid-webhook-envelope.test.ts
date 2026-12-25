// @vitest-environment node
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest"
import crypto from "node:crypto"

const matchEnvelopeMock = vi.fn()
const routeTransactionMock = vi.fn()

vi.mock("@/lib/envelope-matcher", () => ({
  matchEnvelope: (...args: unknown[]) => matchEnvelopeMock(...args),
}))

vi.mock("@/lib/confidence-router", () => ({
  routeTransaction: (...args: unknown[]) => routeTransactionMock(...args),
}))

vi.mock("@/lib/plaid", () => ({
  plaidClient: {
    transactionsSync: vi.fn(),
  },
}))

vi.mock("@/lib/db", () => ({
  prisma: {
    plaidItem: {
      findUnique: vi.fn(),
      update: vi.fn(),
    },
    plaidImportedTransaction: {
      findFirst: vi.fn().mockResolvedValue(null),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}))

vi.mock("@/lib/subscription", () => ({
  requirePremiumOrTrialOrReferralBankLinkPending: vi.fn().mockResolvedValue(true),
}))

vi.mock("@/lib/referral", () => ({
  activateReferral: vi.fn(),
}))

import { prisma } from "@/lib/db"
import { plaidClient } from "@/lib/plaid"
import { POST } from "@/app/api/webhooks/plaid/route"

describe("Plaid webhook envelope routing", () => {
  const fetchMock = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal("fetch", fetchMock)
    process.env.PLAID_WEBHOOK_SECRET = "test-secret"
    process.env.PLAID_IMPORT_HMAC_SECRET = "test-plaid-hmac"
    process.env.OPENAI_API_KEY = "should-not-be-used"

    const findUnique = prisma.plaidItem.findUnique as ReturnType<typeof vi.fn>
    findUnique.mockResolvedValue({
      id: "item-db",
      plaidItemId: "item_plaid",
      accessToken: "access",
      transactionsSyncCursor: null,
      user: { id: "user-1" },
    })
    const createClaim = prisma.plaidImportedTransaction.create as ReturnType<typeof vi.fn>
    createClaim.mockResolvedValue({ id: "claim-1" })
    const findFirstClaim = prisma.plaidImportedTransaction.findFirst as ReturnType<typeof vi.fn>
    findFirstClaim.mockResolvedValue(null)
    const updateItem = prisma.plaidItem.update as ReturnType<typeof vi.fn>
    updateItem.mockResolvedValue({})

    const sync = plaidClient.transactionsSync as ReturnType<typeof vi.fn>
    sync.mockResolvedValue({
      data: {
        added: [
          {
            transaction_id: "txn_1",
            name: "AMZN MKTP",
            merchant_name: "AMZN MKTP",
            amount: 42.5,
            date: "2026-01-02",
            personal_finance_category: { primary: "GENERAL_MERCHANDISE" },
          },
        ],
        has_more: false,
        next_cursor: "cur",
      },
    })

    matchEnvelopeMock.mockResolvedValue(null)
    routeTransactionMock.mockResolvedValue({ route: "pending", id: "pend-1" })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    delete process.env.PLAID_WEBHOOK_SECRET
    delete process.env.OPENAI_API_KEY
  })

  function signedRequest(body: object) {
    const raw = JSON.stringify(body)
    const sig = crypto.createHmac("sha256", "test-secret").update(raw).digest("hex")
    return new Request("http://localhost/api/webhooks/plaid", {
      method: "POST",
      headers: { "Plaid-Verification": sig },
      body: raw,
    })
  }

  it("routes unmatched merchants to pending with zero outbound fetch", async () => {
    const res = await POST(signedRequest({
      webhook_type: "TRANSACTIONS",
      webhook_code: "SYNC_UPDATES_AVAILABLE",
      item_id: "item_plaid",
    }) as unknown as import("next/server").NextRequest)

    expect(res.status).toBe(200)
    expect(matchEnvelopeMock).toHaveBeenCalledWith(
      "user-1",
      "AMZN MKTP",
      "GENERAL_MERCHANDISE",
    )
    expect(routeTransactionMock).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({
        suggestedEnvelopeId: null,
        confidence: 0.3,
      }),
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})