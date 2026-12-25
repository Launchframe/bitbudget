// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({
  prisma: {},
}))
vi.mock("@/lib/envelope-matcher", () => ({
  matchEnvelope: vi.fn(async () => ({ envelopeId: "env-1", confidence: 0.9 })),
}))
vi.mock("@/lib/confidence-router", () => ({
  routeTransaction: vi.fn(async () => {
    throw new Error("route failed")
  }),
}))

const claim = vi.fn()
const release = vi.fn()
vi.mock("@/lib/plaid-import-dedupe", () => ({
  claimPlaidImportedTransaction: (...args: unknown[]) => claim(...args),
  releasePlaidImportedTransactionClaim: (...args: unknown[]) => release(...args),
}))

import { ingestPlaidAddedTransaction } from "@/lib/plaid-account-sync"

describe("ingestPlaidAddedTransaction rollback", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    claim.mockResolvedValue(true)
    release.mockResolvedValue(undefined)
  })

  it("releases dedupe claim when routeTransaction throws", async () => {
    await expect(
      ingestPlaidAddedTransaction("user-1", {
        transaction_id: "plaid-99",
        amount: 12,
        date: "2026-01-01",
        name: "Merchant",
      }),
    ).rejects.toThrow("route failed")

    expect(claim).toHaveBeenCalledWith("user-1", "plaid-99")
    expect(release).toHaveBeenCalledWith("user-1", "plaid-99")
  })
})