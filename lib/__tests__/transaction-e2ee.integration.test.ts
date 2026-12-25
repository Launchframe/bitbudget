// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest"
import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  encryptClientPayload,
} from "@/lib/client-encrypted-payload"
import { deriveAsymmetricSeed, generateKeyPairFromSeed } from "@/lib/crypto"
import { getEnvelopeBalance } from "@/lib/data"
import { compareTransactionsDesc } from "@/lib/data"
import { hydrateTransactionFromApi } from "@/lib/transaction-api-client"
import { buildFullE2eeTransactionCreateData } from "@/lib/transaction-e2ee-server"
import {
  generateRandomTransactionId,
  isRandomTransactionId,
} from "@/lib/transaction-record-crypto"
import { jsonTxnRow } from "@/lib/transaction-json"
import { decryptSingleCachedRow } from "@/lib/txn-cache"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

vi.mock("@/lib/db", () => ({
  prisma: {
    user: { findUnique: vi.fn() },
    transaction: { findMany: vi.fn(), create: vi.fn() },
    envelope: { findFirst: vi.fn() },
  },
}))

vi.mock("@/lib/auth", () => ({ auth: vi.fn() }))
vi.mock("@/lib/btc-price", () => ({
  getBtcPriceForDate: vi.fn(),
  usdToSats: vi.fn(),
}))

describe("full E2EE transaction POC integration", () => {
  let publicKey: Uint8Array
  let secretKey: Uint8Array
  beforeAll(async () => {
    const seed = await deriveAsymmetricSeed("test-pass", "test-salt")
    const kp = generateKeyPairFromSeed(seed)
    publicKey = kp.publicKey
    secretKey = kp.secretKey
  })

  beforeEach(() => {
    vi.clearAllMocks()
  })

  it("uses random UUID ids for E2EE rows", () => {
    const a = generateRandomTransactionId()
    const b = generateRandomTransactionId()
    expect(isRandomTransactionId(a)).toBe(true)
    expect(isRandomTransactionId(b)).toBe(true)
    expect(a).not.toBe(b)
  })

  it("persists future synthetic createdAt (+365d and 2099) via build helper", () => {
    const plusYear = new Date()
    plusYear.setUTCDate(plusYear.getUTCDate() + 365)
    const encYear = encryptClientPayload(
      { payee: "A", notes: null, amount: 1, date: "2026-01-01" },
      publicKey,
    )
    const yearData = buildFullE2eeTransactionCreateData({
      id: generateRandomTransactionId(),
      userId: "u1",
      envelopeId: "e1",
      type: "expense",
      tags: "[]",
      source: "manual",
      encryptedPayload: encYear,
      encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
      syntheticCreatedAt: { explicit: plusYear },
    })
    expect(yearData.createdAt.getTime()).toBe(plusYear.getTime())

    const future = new Date("2099-01-01T00:00:00.000Z")
    const enc = encryptClientPayload(
      { payee: "Coffee", notes: null, amount: 4.5, date: "2026-12-01" },
      publicKey,
    )
    const data = buildFullE2eeTransactionCreateData({
      id: generateRandomTransactionId(),
      userId: "u1",
      envelopeId: "e1",
      type: "expense",
      tags: "[]",
      source: "manual",
      encryptedPayload: enc,
      encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
      syntheticCreatedAt: { explicit: future },
    })
    expect(data.createdAt.toISOString()).toBe(future.toISOString())
    expect(data.amount).toBe(0)
    expect(data.payee).toBe("")
  })

  it("hydrates client display from encryptedPayload (not server createdAt)", () => {
    const enc = encryptClientPayload(
      {
        payee: "Future Payee",
        notes: "secret",
        amount: 12,
        date: "2027-03-15",
      },
      publicKey,
    )
    const apiRow = jsonTxnRow({
      id: generateRandomTransactionId(),
      date: new Date("1970-01-01T00:00:00.000Z"),
      payee: "",
      amount: 0,
      type: "expense",
      envelopeId: "e1",
      tags: "[]",
      notes: null,
      satsAmount: null,
      recurringId: null,
      source: "manual",
      excludeFromMainHistory: false,
      fundingBatchId: null,
      createdAt: new Date("2099-01-01T00:00:00.000Z"),
      updatedAt: new Date("2026-01-02T00:00:00.000Z"),
      encryptedPayload: enc,
      encryptionVersion: CLIENT_PAYLOAD_ENCRYPTION_VERSION,
    }) as ReturnType<typeof hydrateTransactionFromApi> & { encryptedPayload?: string }

    const hydrated = hydrateTransactionFromApi(apiRow, secretKey)
    expect(hydrated.payee).toBe("Future Payee")
    expect(hydrated.amount).toBe(12)
    expect(hydrated.date).toBe("2027-03-15")

    const cached = decryptSingleCachedRow(
      {
        ...apiRow,
        tags: [],
      },
      secretKey,
    )
    const monthKey = "2027-03"
    expect(getEnvelopeBalance([cached], "e1", monthKey)).toBe(-12)

    const older = { ...cached, id: "older", date: "2027-03-20", amount: 5 }
    const newer = { ...cached, id: "newer", date: "2027-03-10", amount: 3 }
    expect(compareTransactionsDesc(older, newer)).toBeLessThan(0)
  })
})