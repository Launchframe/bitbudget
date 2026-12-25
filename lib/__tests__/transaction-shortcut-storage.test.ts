// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest"
import { webcrypto } from "node:crypto"
import {
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
  generatePrivacyKey,
  looksLikeAsymmetricCiphertext,
} from "@/lib/crypto"
import { ShortcutSaveError } from "@/lib/payee-alias-errors"
import {
  decryptTransactionShortcutRow,
  prepareShortcutSensitiveFields,
  shortcutRowLooksEncrypted,
} from "@/lib/transaction-shortcut-storage"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("transaction shortcut storage", () => {
  it("encrypts payee and label for API storage", async () => {
    const privacyKey = generatePrivacyKey()
    const { publicKey, secretKey } = generateKeyPairFromSeed(privacyKey)
    const encrypt = async (plaintext: string) => encryptFieldAsymmetric(plaintext, publicKey)

    const stored = await prepareShortcutSensitiveFields("Coffee Shop", "Morning coffee", encrypt)
    expect(shortcutRowLooksEncrypted(stored)).toBe(true)

    const decoded = decryptTransactionShortcutRow(
      {
        id: "s1",
        payee: stored.payee,
        label: stored.label,
        defaultAmount: 4.5,
        envelopeId: "env",
        usageCount: 0,
      },
      secretKey,
    )
    expect(decoded.payee).toBe("Coffee Shop")
    expect(decoded.label).toBe("Morning coffee")
  })

  it("refuses plaintext storage when encrypt does not produce ciphertext", async () => {
    await expect(
      prepareShortcutSensitiveFields("Coffee", null, async (p) => p),
    ).rejects.toBeInstanceOf(ShortcutSaveError)
  })

  it("passes through legacy plaintext shortcuts", () => {
    const decoded = decryptTransactionShortcutRow(
      {
        id: "s2",
        payee: "Groceries",
        label: null,
        defaultAmount: null,
        envelopeId: "env",
        usageCount: 1,
      },
      null,
    )
    expect(decoded.payee).toBe("Groceries")
    expect(shortcutRowLooksEncrypted(decoded)).toBe(false)
    expect(looksLikeAsymmetricCiphertext(decoded.payee)).toBe(false)
  })
})