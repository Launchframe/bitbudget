// @vitest-environment node
import { webcrypto } from "node:crypto"
import crypto from "node:crypto"
import { beforeAll, beforeEach, afterEach, describe, expect, it, vi } from "vitest"
import {
  deriveAsymmetricSeed,
  generateKeyPairFromSeed,
  publicKeyToHex,
} from "@/lib/crypto"
import { PRIVACY_TIER_FULL_E2EE } from "@/lib/privacy-tier"

const TEST_KEY_B64 = Buffer.alloc(32, 9).toString("base64")

vi.mock("@/lib/plaid", () => ({
  plaidClient: { transactionsSync: vi.fn() },
}))

vi.mock("@/lib/db", () => ({
  prisma: {
    plaidItem: { findUnique: vi.fn(), update: vi.fn() },
    plaidImportedTransaction: { create: vi.fn() },
    user: { findUnique: vi.fn() },
    envelope: { findFirst: vi.fn() },
    encryptedPendingTransaction: { create: vi.fn() },
    encryptedTransaction: { create: vi.fn() },
    pendingTransaction: { create: vi.fn() },
    transaction: { create: vi.fn() },
  },
}))

vi.mock("@/lib/envelope-matcher", () => ({
  matchEnvelope: vi.fn().mockResolvedValue(null),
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
import { encryptServerSecret } from "@/lib/server-token-crypto"
import { plaidTransactionIdDigest } from "@/lib/plaid-import-dedupe"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("Plaid webhook full_e2ee zero-cleartext", () => {
  let publicKeyHex: string
  const syntheticDay = new Date("2030-06-15T00:00:00.000Z")

  beforeEach(() => {
    vi.clearAllMocks()
    process.env.PLAID_WEBHOOK_SECRET = "test-secret"
    process.env.PLAID_TOKEN_ENCRYPTION_KEY = TEST_KEY_B64
    process.env.NODE_ENV = "test"

    return deriveAsymmetricSeed("plaid-webhook-e2ee", "salt").then((seed) => {
      publicKeyHex = publicKeyToHex(generateKeyPairFromSeed(seed).publicKey)
    })
  })

  afterEach(() => {
    delete process.env.PLAID_WEBHOOK_SECRET
    vi.useRealTimers()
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

  it("writes only encrypted pending rows, HMAC dedupe hash, and synthetic createdAt", async () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2030-06-15T14:33:00.000Z"))

    const storedToken = encryptServerSecret("access-plain")
    vi.mocked(prisma.plaidItem.findUnique).mockResolvedValue({
      id: "item-db",
      plaidItemId: "item_plaid",
      accessToken: storedToken,
      transactionsSyncCursor: null,
      user: { id: "user-e2ee" },
    } as never)

    vi.mocked(prisma.user.findUnique).mockResolvedValue({
      publicKey: publicKeyHex,
      privacyTier: PRIVACY_TIER_FULL_E2EE,
    } as never)

    vi.mocked(prisma.plaidImportedTransaction.create).mockResolvedValue({ id: "claim-1" } as never)
    vi.mocked(prisma.encryptedPendingTransaction.create).mockResolvedValue({ id: "ep-1" } as never)
    vi.mocked(prisma.plaidItem.update).mockResolvedValue({} as never)

    const sync = plaidClient.transactionsSync as ReturnType<typeof vi.fn>
    sync.mockResolvedValue({
      data: {
        added: [
          {
            transaction_id: "txn_secret_id",
            name: "AMZN MKTP",
            merchant_name: "Amazon",
            amount: 42.5,
            date: "2030-06-10",
            personal_finance_category: { primary: "GENERAL_MERCHANDISE" },
          },
        ],
        has_more: false,
        next_cursor: "cur",
      },
    })

    const res = await POST(
      signedRequest({
        webhook_type: "TRANSACTIONS",
        webhook_code: "SYNC_UPDATES_AVAILABLE",
        item_id: "item_plaid",
      }) as never,
    )
    expect(res.status).toBe(200)
    expect(sync).toHaveBeenCalledWith(
      expect.objectContaining({ access_token: "access-plain" }),
    )

    const dedupeData = vi.mocked(prisma.plaidImportedTransaction.create).mock.calls[0]![0]!
      .data as { plaidTransactionIdHash: string; createdAt: Date; plaidTransactionId?: string }
    expect(dedupeData.plaidTransactionIdHash).toBe(
      plaidTransactionIdDigest("user-e2ee", "txn_secret_id"),
    )
    expect(dedupeData.createdAt.toISOString()).toBe(syntheticDay.toISOString())
    expect(dedupeData.plaidTransactionId).toBeUndefined()

    expect(prisma.pendingTransaction.create).not.toHaveBeenCalled()
    expect(prisma.transaction.create).not.toHaveBeenCalled()

    const pendingData = vi.mocked(prisma.encryptedPendingTransaction.create).mock.calls[0]![0]!
      .data as { encryptedPayload: string; createdAt: Date }
    expect(pendingData.createdAt.toISOString()).toBe(syntheticDay.toISOString())
    expect(pendingData.encryptedPayload).not.toContain("Amazon")
    expect(pendingData.encryptedPayload).not.toContain("42.5")
    expect(pendingData.encryptedPayload).not.toContain("txn_secret_id")
  })
})