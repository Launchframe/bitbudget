// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({
  prisma: { pendingStatementBatch: { create: vi.fn() } },
}))

vi.mock("@/lib/server-encrypt", () => ({
  encryptFieldForUser: vi.fn(() => "enc-inst"),
}))

vi.mock("@/lib/transaction-tier-router", () => ({
  sealJsonForUser: vi.fn(() => {
    throw new Error("seal failed")
  }),
}))

describe("createSealedEmailStatementBatch", () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("fails closed when sealing throws", async () => {
    const { createSealedEmailStatementBatch, StatementBatchSealError } = await import(
      "@/lib/inbound-email-statement-batch"
    )
    const { prisma } = await import("@/lib/db")
    await expect(
      createSealedEmailStatementBatch({
        userId: "u1",
        publicKeyHex: "00".repeat(32),
        result: {
          format: "fold_csv",
          institutionName: "Bank",
          totalRows: 1,
          skippedRows: 0,
          transactions: [
            {
              date: "2026-01-01",
              payee: "Shop",
              amount: -5,
              type: "expense",
              envelopeName: "Uncategorized",
              notes: null,
            },
          ],
        },
      }),
    ).rejects.toBeInstanceOf(StatementBatchSealError)
    expect(prisma.pendingStatementBatch.create).not.toHaveBeenCalled()
  })
})