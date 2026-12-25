// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import { deriveAsymmetricSeed, generateKeyPairFromSeed } from "@/lib/crypto"
import { decryptClientPayload } from "@/lib/client-encrypted-payload"
import { buildEncryptedPendingConfirmBody } from "@/lib/transaction-api-client"
import type { TransactionSecretPayload } from "@/lib/transaction-record-crypto"

beforeAll(() => {
  if (!globalThis.crypto) globalThis.crypto = webcrypto as unknown as Crypto
})

describe("encrypted pending confirm payload", () => {
  it("preserves edited date and tags in sealed transaction payload", async () => {
    const seed = await deriveAsymmetricSeed("pending-date-tags", "salt")
    const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
    const body = buildEncryptedPendingConfirmBody(
      {
        source: "plaid",
        payee: "Shop",
        amount: 25,
        date: "2026-03-01",
        notes: null,
        suggestedEnvelopeId: "env-1",
      },
      "env-1",
      publicKey,
      {
        date: "2026-03-15",
        tags: ["groceries", "reviewed"],
      },
    )
    const secrets = decryptClientPayload<TransactionSecretPayload>(body.encryptedPayload, secretKey)
    expect(secrets.date).toBe("2026-03-15")
    expect(secrets.tags).toEqual(["groceries", "reviewed"])
  })
})