// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

vi.mock("@/lib/db", () => ({
  prisma: {
    plaidImportedTransaction: {
      findFirst: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
      deleteMany: vi.fn(),
    },
  },
}))

import { prisma } from "@/lib/db"
import {
  isPlaidTransactionAlreadyImported,
  plaidTransactionIdDigest,
  plaidTransactionIdLegacySha256Digest,
  PlaidImportHmacSecretMissingError,
} from "@/lib/plaid-import-dedupe"

describe("plaid-import-dedupe", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    delete process.env.PLAID_IMPORT_HMAC_SECRET
    vi.stubEnv("NODE_ENV", "test")
  })

  it("treats legacy sha256 migration digest as already imported and upgrades hash to HMAC", async () => {
    const userId = "user-1"
    const plaidId = "plaid-tx-abc"
    const legacy = plaidTransactionIdLegacySha256Digest(userId, plaidId)
    const hmac = plaidTransactionIdDigest(userId, plaidId)
    expect(legacy).not.toBe(hmac)

    vi.mocked(prisma.plaidImportedTransaction.findFirst).mockResolvedValue({
      id: "row-1",
      plaidTransactionIdHash: legacy,
    } as never)
    vi.mocked(prisma.plaidImportedTransaction.update).mockResolvedValue({} as never)

    const imported = await isPlaidTransactionAlreadyImported(userId, plaidId)
    expect(imported).toBe(true)
    expect(prisma.plaidImportedTransaction.update).toHaveBeenCalledWith({
      where: { id: "row-1" },
      data: { plaidTransactionIdHash: hmac },
    })
  })

  it("throws in production when PLAID_IMPORT_HMAC_SECRET is unset", async () => {
    vi.stubEnv("NODE_ENV", "production")
    expect(() => plaidTransactionIdDigest("u", "p")).toThrow(PlaidImportHmacSecretMissingError)
  })
})