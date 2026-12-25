// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import { CLIENT_PAYLOAD_ENCRYPTION_VERSION } from "@/lib/client-encrypted-payload"
import {
  deriveAsymmetricSeed,
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
  hexToPublicKey,
  publicKeyToHex,
} from "@/lib/crypto"
import { PRIVACY_TIER_FULL_E2EE, PRIVACY_TIER_STANDARD } from "@/lib/privacy-tier"

vi.mock("@/lib/db", () => ({
  prisma: {
    encryptedTransaction: { create: vi.fn(), findMany: vi.fn() },
    encryptedPendingTransaction: { create: vi.fn(), findMany: vi.fn() },
    transaction: { create: vi.fn() },
    pendingTransaction: { create: vi.fn() },
  },
}))

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("transaction tier router (split tables)", () => {
  let publicKeyHex: string

  beforeAll(async () => {
    const seed = await deriveAsymmetricSeed("tier-router", "salt")
    publicKeyHex = publicKeyToHex(generateKeyPairFromSeed(seed).publicKey)
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("fail-closed: blocks plaintext Transaction writes for full_e2ee", async () => {
    const {
      assertPlaintextTransactionWriteAllowed,
      PlaintextTransactionWriteForbiddenError,
    } = await import("@/lib/transaction-tier-router")
    expect(() => assertPlaintextTransactionWriteAllowed(PRIVACY_TIER_FULL_E2EE)).toThrow(
      PlaintextTransactionWriteForbiddenError,
    )
    expect(() => assertPlaintextTransactionWriteAllowed(PRIVACY_TIER_STANDARD)).not.toThrow()
  })

  it("fail-closed: requires publicKey before sealing for full_e2ee ingest", async () => {
    const { assertEncryptionPublicKeyPresent, EncryptionPublicKeyRequiredError } = await import(
      "@/lib/transaction-tier-router"
    )
    expect(() => assertEncryptionPublicKeyPresent(null)).toThrow(EncryptionPublicKeyRequiredError)
    expect(() => assertEncryptionPublicKeyPresent("")).toThrow(EncryptionPublicKeyRequiredError)
    expect(() => assertEncryptionPublicKeyPresent(publicKeyHex)).not.toThrow()
  })

  it("routes full_e2ee creates to EncryptedTransaction with future synthetic createdAt", async () => {
    const { prisma } = await import("@/lib/db")
    const { createEncryptedTransactionForUser } = await import("@/lib/transaction-tier-router")
    const seed = await deriveAsymmetricSeed("tier-router", "salt")
    const { publicKey } = generateKeyPairFromSeed(seed)
    const enc = encryptFieldAsymmetric(
      JSON.stringify({
        envelopeId: "env1",
        type: "expense",
        tags: [],
        source: "manual",
        payee: "Test",
        notes: null,
        amount: 10,
        date: "2030-01-01",
      }),
      publicKey,
    )

    const future = new Date("2030-01-01T00:00:00.000Z")
    vi.mocked(prisma.encryptedTransaction.create).mockResolvedValue({
      id: "11111111-1111-4111-8111-111111111111",
      userId: "u1",
      encryptedPayload: enc,
      encryptionVersion: 1,
      createdAt: future,
      updatedAt: future,
    } as never)

    await createEncryptedTransactionForUser({
      userId: "u1",
      privacyTier: PRIVACY_TIER_FULL_E2EE,
      publicKeyHex,
      encryptedPayload: enc,
      encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
      syntheticCreatedAt: { explicit: future },
    })

    expect(prisma.transaction.create).not.toHaveBeenCalled()
    const data = vi.mocked(prisma.encryptedTransaction.create).mock.calls[0]![0]!.data as {
      createdAt: Date
      encryptedPayload: string
    }
    expect(data.createdAt.toISOString()).toBe(future.toISOString())
    expect(data.encryptedPayload).toBe(enc)
  })

  it("routes standard Plaid pending to plaintext PendingTransaction", async () => {
    const { prisma } = await import("@/lib/db")
    const { routePlaidIngestForUser } = await import("@/lib/transaction-tier-router")
    vi.mocked(prisma.pendingTransaction.create).mockResolvedValue({ id: "p1" } as never)
    vi.mocked(prisma.encryptedPendingTransaction.create).mockResolvedValue({ id: "e1" } as never)

    await routePlaidIngestForUser({
      userId: "u1",
      privacyTier: PRIVACY_TIER_STANDARD,
      publicKeyHex,
      confidence: 0.2,
      suggestedEnvelopeId: null,
      cleartext: {
        payee: "Store",
        amount: 12,
        date: new Date("2026-01-01"),
        source: "plaid",
        category: "FOOD",
        plaidTransactionId: "txn_plain",
      },
    })

    expect(prisma.pendingTransaction.create).toHaveBeenCalled()
    expect(prisma.encryptedPendingTransaction.create).not.toHaveBeenCalled()
  })

  it("full_e2ee Plaid lands in EncryptedPendingTransaction with no plaintext financial columns", async () => {
    const { prisma } = await import("@/lib/db")
    const { routePlaidIngestForUser } = await import("@/lib/transaction-tier-router")
    vi.mocked(prisma.encryptedPendingTransaction.create).mockResolvedValue({ id: "ep1" } as never)

    await routePlaidIngestForUser({
      userId: "u1",
      privacyTier: PRIVACY_TIER_FULL_E2EE,
      publicKeyHex,
      confidence: 0.2,
      suggestedEnvelopeId: "env1",
      cleartext: {
        payee: "Whole Foods",
        amount: 42.5,
        date: new Date("2026-03-01"),
        source: "plaid",
        category: "FOOD_AND_DRINK",
        plaidTransactionId: "txn_secret",
      },
    })

    expect(prisma.pendingTransaction.create).not.toHaveBeenCalled()
    const data = vi.mocked(prisma.encryptedPendingTransaction.create).mock.calls[0]![0]!
      .data as { encryptedPayload: string }
    expect(data.encryptedPayload).not.toContain("Whole Foods")
    expect(data.encryptedPayload).not.toContain("FOOD_AND_DRINK")
    expect(data.encryptedPayload).not.toContain("42.5")
    expect(encryptFieldAsymmetric("", hexToPublicKey(publicKeyHex))).toBeTruthy()
  })
})