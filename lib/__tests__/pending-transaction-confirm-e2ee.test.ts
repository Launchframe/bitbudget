// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { deriveAsymmetricSeed, generateKeyPairFromSeed } from "@/lib/crypto"
import { encryptClientPayload } from "@/lib/client-encrypted-payload"

beforeAll(() => {
  if (!globalThis.crypto) globalThis.crypto = webcrypto as unknown as Crypto
})

vi.mock("@/lib/db", () => ({
  prisma: {
    $transaction: vi.fn(),
    pendingTransaction: { findFirst: vi.fn(), deleteMany: vi.fn() },
    transaction: { create: vi.fn() },
    encryptedPendingTransaction: { deleteMany: vi.fn() },
    encryptedTransaction: { create: vi.fn() },
    user: { findUnique: vi.fn() },
  },
}))

import { prisma } from "@/lib/db"
import {
  confirmEncryptedPendingTransactionAtomic,
  confirmPendingTransactionAtomic,
} from "@/lib/pending-transaction-confirm"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"

describe("pending confirm full_e2ee", () => {
  beforeEach(() => {
    vi.clearAllMocks()
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ privacyTier: "full_e2ee" } as never)
  })

  it("confirmPendingTransactionAtomic rejects full_e2ee users (plaintext path)", async () => {
    vi.mocked(prisma.user.findUnique).mockResolvedValue({ privacyTier: "full_e2ee" } as never)
    await expect(confirmPendingTransactionAtomic("u1", "p1", "env-1")).rejects.toThrow(/full_e2ee/)
  })

  it("confirmEncryptedPendingTransactionAtomic moves pending to encrypted transaction", async () => {
    vi.mocked(prisma.$transaction).mockImplementation(async (fn) => {
      const tx = {
        encryptedPendingTransaction: {
          deleteMany: vi.fn().mockResolvedValue({ count: 1 }),
        },
        encryptedTransaction: {
          create: vi.fn().mockResolvedValue({
            id: "tx-1",
            encryptedPayload: "cipher",
            encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
            createdAt: new Date("2026-01-01T00:00:00.000Z"),
            updatedAt: new Date("2026-01-01T00:00:00.000Z"),
          }),
        },
      }
      return fn(tx as never)
    })

    const seed = await deriveAsymmetricSeed("pending-confirm-e2ee", "salt")
    const { publicKey } = generateKeyPairFromSeed(seed)
    const encryptedPayload = encryptClientPayload(
      {
        envelopeId: "env-1",
        type: "expense",
        tags: [],
        source: "manual",
        payee: "Shop",
        notes: null,
        amount: 10,
        date: "2026-01-01",
      },
      publicKey,
    )
    const out = await confirmEncryptedPendingTransactionAtomic("u1", "pend-1", {
      id: "pend-1",
      encryptedPayload,
      encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
    })
    expect(out?.id).toBe("tx-1")
  })
})