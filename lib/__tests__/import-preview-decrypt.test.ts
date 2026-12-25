// @vitest-environment node
import { webcrypto } from "node:crypto"
import { beforeAll, describe, expect, it } from "vitest"
import {
  generateKeyPairFromSeed,
  encryptFieldAsymmetric,
  publicKeyToHex,
} from "@/lib/crypto"
import { sealJsonForUser } from "@/lib/transaction-tier-router"
import { decryptParsedTransactionsForPreview } from "@/lib/import-preview-decrypt"
import type { ParsedTransaction } from "@/lib/csv"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("decryptParsedTransactionsForPreview", () => {
  it("decrypts payee when secret key is available", () => {
    const { secretKey, publicKey } = generateKeyPairFromSeed(new Uint8Array(32).fill(7))
    const rows: ParsedTransaction[] = [
      {
        date: "2026-03-01",
        payee: encryptFieldAsymmetric("Coffee Shop", publicKey),
        amount: 5,
        type: "expense",
        envelopeName: "Uncategorized",
        notes: null,
      },
    ]
    const out = decryptParsedTransactionsForPreview(rows, secretKey)
    expect(out[0]!.payee).toBe("Coffee Shop")
  })

  it("unseals a single-blob pending batch and decrypts payees", () => {
    const { secretKey, publicKey } = generateKeyPairFromSeed(new Uint8Array(32).fill(3))
    const rows: ParsedTransaction[] = [
      {
        date: "2026-03-01",
        payee: "Grocery",
        amount: -20,
        type: "expense",
        envelopeName: "Uncategorized",
        notes: null,
      },
    ]
    const sealed = sealJsonForUser(publicKeyToHex(publicKey), rows)
    const out = decryptParsedTransactionsForPreview(sealed, secretKey)
    expect(out).toHaveLength(1)
    expect(out[0]!.payee).toBe("Grocery")
    expect(out[0]!.amount).toBe(-20)
  })

  it("masks ciphertext when no secret key", () => {
    const { publicKey } = generateKeyPairFromSeed(new Uint8Array(32).fill(9))
    const rows: ParsedTransaction[] = [
      {
        date: "2026-03-01",
        payee: encryptFieldAsymmetric("Secret", publicKey),
        amount: 5,
        type: "expense",
        envelopeName: "Uncategorized",
        notes: null,
      },
    ]
    const out = decryptParsedTransactionsForPreview(rows, null)
    expect(out[0]!.payee).not.toBe("Secret")
    expect(out[0]!.payee).toBe("(encrypted)")
  })
})
