// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import { generateKeyPairFromSeed, deriveAsymmetricSeed } from "@/lib/crypto"
import {
  buildEncryptedPendingConfirmBody,
  buildEncryptedTransactionPostBody,
  hydrateTransactionFromApi,
} from "@/lib/transaction-api-client"
import { decryptClientPayload } from "@/lib/client-encrypted-payload"
import type { TransactionSecretPayload } from "@/lib/transaction-record-crypto"

beforeAll(() => {
  if (!globalThis.crypto) globalThis.crypto = webcrypto as unknown as Crypto
})

describe("transaction-api-client full_e2ee payloads", () => {
  it("buildEncryptedTransactionPostBody omits plaintext financial fields", async () => {
    const seed = await deriveAsymmetricSeed("test-seed-api-client", "salt")
    const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
    const body = buildEncryptedTransactionPostBody(
      {
        payee: "Coffee",
        amount: 4.5,
        date: "2026-01-02",
        type: "expense",
        envelopeId: "env-1",
        tags: [],
        source: "manual",
        notes: null,
      },
      publicKey,
    )
    expect(body.payee).toBeUndefined()
    expect(body.amount).toBeUndefined()
    expect(typeof body.encryptedPayload).toBe("string")
    const secrets = decryptClientPayload<TransactionSecretPayload>(
      body.encryptedPayload as string,
      secretKey,
    )
    expect(secrets.payee).toBe("Coffee")
    expect(secrets.amount).toBe(4.5)

    const hydrated = hydrateTransactionFromApi(
      {
        id: "uuid-1",
        encryptedPayload: body.encryptedPayload as string,
        encryptionVersion: body.encryptionVersion as number,
        createdAt: "2026-01-02T00:00:00.000Z",
        updatedAt: "2026-01-02T00:00:00.000Z",
        date: "",
        payee: "",
        amount: 0,
        type: "expense",
        envelopeId: "",
        tags: [],
      },
      secretKey,
    )
    expect(hydrated.payee).toBe("Coffee")
  })

  it("buildEncryptedPendingConfirmBody seals confirmed transaction secrets", async () => {
    const seed = await deriveAsymmetricSeed("test-seed-pending-confirm", "salt")
    const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
    const enc = buildEncryptedPendingConfirmBody(
      {
        source: "plaid",
        payee: "Shop",
        amount: 20,
        date: "2026-03-01",
        notes: null,
        suggestedEnvelopeId: "env-2",
      },
      "env-2",
      publicKey,
    )
    const secrets = decryptClientPayload<TransactionSecretPayload>(enc.encryptedPayload, secretKey)
    expect(secrets.envelopeId).toBe("env-2")
    expect(secrets.payee).toBe("Shop")
  })
})