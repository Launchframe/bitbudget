// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"
import { RECOVERY_EXPORT_CATEGORIES } from "@/lib/recovery-export-categories"
import { assertRecoveryExportContainsNoSecrets } from "@/lib/recovery-export-opsec"

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    encryptedTransaction: { findMany: vi.fn() },
    encryptedPendingTransaction: { findMany: vi.fn() },
    transaction: { findMany: vi.fn() },
    pendingTransaction: { findMany: vi.fn() },
    envelope: { findMany: vi.fn() },
    tag: { findMany: vi.fn() },
    recurringTransaction: { findMany: vi.fn() },
    savingsGoal: { findMany: vi.fn() },
    envelopeFundingBatch: { findMany: vi.fn() },
    recurringFundingRule: { findMany: vi.fn() },
    payeeDisplayAlias: { findMany: vi.fn() },
    transactionShortcut: { findMany: vi.fn() },
    runwayPlan: { findUnique: vi.fn() },
    btcLoan: { findMany: vi.fn() },
    pendingBtcSale: { findMany: vi.fn() },
    runwayJournalEntry: { findMany: vi.fn() },
    plaidItem: { findMany: vi.fn() },
  },
}))

import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { POST } from "@/app/api/export/recovery/route"

const userId = "user_export_test"

function postRequest(body: Record<string, unknown>) {
  return new Request("http://localhost/api/export/recovery", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  }) as never
}

const poisonAccessToken = "plaid-access-token-should-never-export-abc123"

describe("POST /api/export/recovery", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(auth).mockResolvedValue({ user: { id: userId } } as never)
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ privacyTier: "standard" } as never)
    vi.mocked(prisma.transaction.findMany).mockResolvedValue([
      { id: "t1", userId, envelopeId: "e1", payee: "enc-payee", amount: 5, type: "expense" },
    ] as never)
    vi.mocked(prisma.pendingTransaction.findMany).mockResolvedValue([])
    vi.mocked(prisma.encryptedTransaction.findMany).mockResolvedValue([])
    vi.mocked(prisma.encryptedPendingTransaction.findMany).mockResolvedValue([])
    vi.mocked(prisma.envelope.findMany).mockResolvedValue([])
    vi.mocked(prisma.tag.findMany).mockResolvedValue([])
    vi.mocked(prisma.recurringTransaction.findMany).mockResolvedValue([])
    vi.mocked(prisma.savingsGoal.findMany).mockResolvedValue([])
    vi.mocked(prisma.envelopeFundingBatch.findMany).mockResolvedValue([])
    vi.mocked(prisma.recurringFundingRule.findMany).mockResolvedValue([])
    vi.mocked(prisma.payeeDisplayAlias.findMany).mockResolvedValue([])
    vi.mocked(prisma.transactionShortcut.findMany).mockResolvedValue([])
    vi.mocked(prisma.runwayPlan.findUnique).mockResolvedValue(null)
    vi.mocked(prisma.btcLoan.findMany).mockResolvedValue([])
    vi.mocked(prisma.pendingBtcSale.findMany).mockResolvedValue([])
    vi.mocked(prisma.runwayJournalEntry.findMany).mockResolvedValue([])
    vi.mocked(prisma.plaidItem.findMany).mockResolvedValue([
      {
        id: "pi1",
        plaidItemId: "plaid_item_1",
        institutionName: "Test Bank",
        consentTimestamp: new Date("2026-01-01T00:00:00.000Z"),
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        accounts: [{ id: "pa1", accountName: "Checking", mask: "1234", type: "depository" }],
      },
    ] as never)
  })

  it("returns 401 when unauthenticated", async () => {
    vi.mocked(auth).mockResolvedValue(null as never)
    const res = await POST(postRequest({ all: true }))
    expect(res.status).toBe(401)
  })

  it("sets Cache-Control private no-store on success", async () => {
    const res = await POST(postRequest({ categories: ["connected_banks"] }))
    expect(res.headers.get("Cache-Control")).toBe("private, no-store")
  })

  it("exports only requested categories", async () => {
    const res = await POST(postRequest({ categories: ["connected_banks"] }))
    expect(res.status).toBe(200)
    const json = (await res.json()) as {
      formatVersion: number
      categories: string[]
      data: Record<string, unknown>
      counts: Record<string, number>
      checksum: string
    }
    expect(json.formatVersion).toBe(1)
    expect(json.categories).toEqual(["connected_banks"])
    expect(json.data.transactions).toBeUndefined()
    expect(json.data.connected_banks).toBeDefined()
    expect(prisma.transaction.findMany).not.toHaveBeenCalled()
    expect(prisma.plaidItem.findMany).toHaveBeenCalled()
  })

  it("all: true includes every category", async () => {
    const res = await POST(postRequest({ all: true }))
    expect(res.status).toBe(200)
    const json = (await res.json()) as { categories: string[] }
    expect(json.categories).toEqual([...RECOVERY_EXPORT_CATEGORIES])
  })

  it("full_e2ee reads encrypted transaction tables only", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ privacyTier: "full_e2ee" } as never)
    vi.mocked(prisma.encryptedTransaction.findMany).mockResolvedValue([
      {
        id: "uuid-1",
        userId,
        encryptedPayload: "v1:aa",
        encryptionVersion: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
      },
    ] as never)
    vi.mocked(prisma.encryptedPendingTransaction.findMany).mockResolvedValue([])

    const res = await POST(
      postRequest({ categories: ["transactions", "pending_transactions"] }),
    )
    expect(res.status).toBe(200)
    const json = (await res.json()) as {
      privacyTier: string
      data: { transactions?: unknown[]; pending_transactions?: unknown[] }
    }
    expect(json.privacyTier).toBe("full_e2ee")
    expect(json.data.transactions).toHaveLength(1)
    expect(prisma.encryptedTransaction.findMany).toHaveBeenCalled()
    expect(prisma.transaction.findMany).not.toHaveBeenCalled()
    expect(prisma.pendingTransaction.findMany).not.toHaveBeenCalled()
  })

  it("does not block export when institution name contains nsec substring", async () => {
    vi.mocked(prisma.plaidItem.findMany).mockResolvedValue([
      {
        id: "pi1",
        plaidItemId: "plaid_item_1",
        institutionName: "Insecure Bank",
        consentTimestamp: new Date("2026-01-01T00:00:00.000Z"),
        createdAt: new Date("2026-01-01T00:00:00.000Z"),
        accounts: [],
      },
    ] as never)
    const res = await POST(postRequest({ categories: ["connected_banks"] }))
    expect(res.status).toBe(200)
  })

  it("never includes access tokens, oauth tokens, or privacy key material in export JSON", async () => {
    const res = await POST(postRequest({ all: true }))
    expect(res.status).toBe(200)
    const text = await res.text()
    expect(text).not.toContain(poisonAccessToken)
    expect(() => assertRecoveryExportContainsNoSecrets(text)).not.toThrow()
  })
})