// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest"
import { webcrypto } from "node:crypto"
import {
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
  generatePrivacyKey,
  looksLikeAsymmetricCiphertext,
} from "@/lib/crypto"
import { PayeeAliasSaveError } from "@/lib/payee-alias-errors"
import {
  ALIAS_LOOKUP_PREFIX,
  decryptPayeeAliasApiRows,
  isValidEncryptedAliasLookupKey,
  legacyPayeeAliasLookupKey,
  payeeAliasLookupKey,
  preparePayeeAliasUpsertBody,
} from "@/lib/payee-alias-storage"
import { ENCRYPTED_DISPLAY } from "@/lib/encrypted-display"
import { decryptMerchantField } from "@/lib/merchant-field-crypto"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

describe("payee alias storage", () => {
  it("derives stable lookup keys from privacy seed", () => {
    const seed = "aa".repeat(32)
    const a = payeeAliasLookupKey("wm supercenter", seed)
    const b = payeeAliasLookupKey("wm supercenter", seed)
    expect(a).toBe(b)
    expect(isValidEncryptedAliasLookupKey(a)).toBe(true)
    expect(a.startsWith(ALIAS_LOOKUP_PREFIX)).toBe(true)
    expect(a).not.toBe(legacyPayeeAliasLookupKey("wm supercenter"))
  })

  it("encrypts alias bodies and decrypts for matching", async () => {
    const privacyKey = generatePrivacyKey()
    const { publicKey, secretKey } = generateKeyPairFromSeed(privacyKey)
    const encrypt = async (plaintext: string) => encryptFieldAsymmetric(plaintext, publicKey)

    const body = await preparePayeeAliasUpsertBody(
      "WM SUPERCENTER 1234",
      "Walmart",
      encrypt,
      privacyKey,
    )

    expect(looksLikeAsymmetricCiphertext(body.canonicalPayee)).toBe(true)
    expect(looksLikeAsymmetricCiphertext(body.sourceNormalized)).toBe(true)
    expect("migrationSourceLabel" in body).toBe(false)
    expect("sourceLabel" in body).toBe(false)

    const decrypted = decryptPayeeAliasApiRows(
      [
        {
          id: "a1",
          sourceLookupKey: body.sourceLookupKey,
          sourceNormalized: body.sourceNormalized,
          canonicalPayee: body.canonicalPayee,
        },
      ],
      secretKey,
    )
    expect(decrypted[0]?.sourceNormalized).toBe("wm supercenter 1234")
    expect(decrypted[0]?.canonicalPayee).toBe("Walmart")
  })

  it("shows placeholder for ciphertext when session is locked", () => {
    const { publicKey } = generateKeyPairFromSeed(generatePrivacyKey())
    const ciphertext = encryptFieldAsymmetric("Secret Payee", publicKey)
    expect(decryptMerchantField(ciphertext, null)).toBe(ENCRYPTED_DISPLAY)
  })

  it("refuses plaintext fallback without privacy key", async () => {
    await expect(
      preparePayeeAliasUpsertBody("Costco", "Costco Wholesale", async (p) => p, null),
    ).rejects.toBeInstanceOf(PayeeAliasSaveError)
  })
})