// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  decryptClientPayload,
  encryptClientPayload,
  validateClientEncryptedPayload,
} from "@/lib/client-encrypted-payload"
import { deriveAsymmetricSeed, generateKeyPairFromSeed } from "@/lib/crypto"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("client-encrypted-payload", () => {
  it("round-trips JSON payloads with asymmetric encryption", async () => {
    const seed = await deriveAsymmetricSeed("pass", "salt")
    const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
    const enc = encryptClientPayload({ incomeUsd: 4200, lines: [] }, publicKey)
    expect(validateClientEncryptedPayload(enc)).toBe(true)
    const decoded = decryptClientPayload<{ incomeUsd: number; lines: unknown[] }>(enc, secretKey)
    expect(decoded.incomeUsd).toBe(4200)
  })

  it("exports a stable encryption version constant", () => {
    expect(CLIENT_PAYLOAD_ENCRYPTION_VERSION).toBe(1)
  })
})