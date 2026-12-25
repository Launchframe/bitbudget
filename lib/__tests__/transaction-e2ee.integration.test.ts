// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  encryptClientPayload,
} from "@/lib/client-encrypted-payload"
import { compareTransactionsDesc, getEnvelopeBalance } from "@/lib/data"
import { deriveAsymmetricSeed, generateKeyPairFromSeed } from "@/lib/crypto"
import { hydrateTransactionFromApi } from "@/lib/transaction-api-client"
import { createEncryptedTransactionForUser } from "@/lib/transaction-tier-router"
import {
  generateRandomTransactionId,
  isRandomTransactionId,
} from "@/lib/transaction-record-crypto"
import { jsonEncryptedTxnRow } from "@/lib/transaction-json"
import { decryptSingleCachedRow } from "@/lib/txn-cache"
import { PRIVACY_TIER_FULL_E2EE } from "@/lib/privacy-tier"
import { vi, beforeEach } from "vitest"

vi.mock("@/lib/db", () => ({
  prisma: {
    encryptedTransaction: { create: vi.fn() },
  },
}))

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("EncryptedTransaction split-table integration", () => {
  let publicKey: Uint8Array
  let secretKey: Uint8Array
  let publicKeyHex: string

  beforeAll(async () => {
    const seed = await deriveAsymmetricSeed("split-table", "salt")
    const kp = generateKeyPairFromSeed(seed)
    publicKey = kp.publicKey
    secretKey = kp.secretKey
    const { publicKeyToHex } = await import("@/lib/crypto")
    publicKeyHex = publicKeyToHex(publicKey)
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("uses random UUID ids", () => {
    expect(isRandomTransactionId(generateRandomTransactionId())).toBe(true)
  })

  it("future createdAt on create + client sort/balance use decrypted date", async () => {
    const { prisma } = await import("@/lib/db")
    const future = new Date("2030-01-01T00:00:00.000Z")
    const enc = encryptClientPayload(
      {
        envelopeId: "e1",
        type: "expense",
        tags: [],
        source: "manual",
        payee: "Future Payee",
        notes: null,
        amount: 12,
        date: "2027-03-15",
      },
      publicKey,
    )

    vi.mocked(prisma.encryptedTransaction.create).mockImplementation((async (args: {
      data: {
        id: string
        userId: string
        encryptedPayload: string
        encryptionVersion: number
        createdAt: Date
        updatedAt: Date
      }
    }) => {
      const { data } = args
      const row = data as {
        id: string
        userId: string
        encryptedPayload: string
        encryptionVersion: number
        createdAt: Date
        updatedAt: Date
      }
      return {
        id: row.id,
        userId: row.userId,
        encryptedPayload: row.encryptedPayload,
        encryptionVersion: row.encryptionVersion,
        createdAt: row.createdAt,
        updatedAt: row.updatedAt,
      }
    }) as never)

    const row = await createEncryptedTransactionForUser({
      userId: "u1",
      privacyTier: PRIVACY_TIER_FULL_E2EE,
      publicKeyHex,
      encryptedPayload: enc,
      encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
      syntheticCreatedAt: { explicit: future },
    })

    expect(row.createdAt.toISOString()).toBe(future.toISOString())
    const apiRow = jsonEncryptedTxnRow(row as never)
    const hydrated = hydrateTransactionFromApi(
      {
        ...apiRow,
        type: "expense",
        envelopeId: "e1",
        payee: "",
        amount: 0,
        date: "1970-01-01",
        tags: [],
        notes: null,
      },
      secretKey,
    )
    expect(hydrated.date).toBe("2027-03-15")
    expect(hydrated.createdAt).toBe(future.toISOString())

    const cached = decryptSingleCachedRow(
      {
        id: apiRow.id,
        date: "1970-01-01",
        payee: "",
        amount: 0,
        type: "expense",
        envelopeId: "e1",
        tags: [],
        notes: null,
        satsAmount: null,
        recurringId: null,
        encryptedPayload: enc,
        encryptionVersion: 1,
        createdAt: future.toISOString(),
        updatedAt: future.toISOString(),
      },
      secretKey,
    )
    expect(getEnvelopeBalance([cached], "e1", "2027-03")).toBe(-12)

    const older = { ...cached, id: "older", date: "2027-03-20", amount: 5 }
    const newer = { ...cached, id: "newer", date: "2027-03-10", amount: 3 }
    expect(compareTransactionsDesc(older, newer)).toBeLessThan(0)
  })
})