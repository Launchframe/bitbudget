// @vitest-environment node
import { beforeAll, describe, expect, it } from "vitest"
import { webcrypto } from "node:crypto"
import {
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
  generatePrivacyKey,
  looksLikeAsymmetricCiphertext,
} from "@/lib/crypto"
import {
  ALIAS_LOOKUP_PREFIX,
  decryptPayeeAliasApiRows,
  legacyPayeeAliasLookupKey,
  payeeAliasLookupKey,
  preparePayeeAliasUpsertBody,
} from "@/lib/payee-alias-storage"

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
    expect("sourceLookupKey" in body).toBe(true)
    if (!("sourceLookupKey" in body)) return

    expect(looksLikeAsymmetricCiphertext(body.canonicalPayee)).toBe(true)
    expect(looksLikeAsymmetricCiphertext(body.sourceNormalized)).toBe(true)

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

  it("reads legacy plaintext rows unchanged", () => {
    const rows = decryptPayeeAliasApiRows(
      [
        {
          id: "leg",
          sourceLookupKey: legacyPayeeAliasLookupKey("walmart"),
          sourceNormalized: "walmart",
          canonicalPayee: "Walmart",
        },
      ],
      null,
    )
    expect(rows[0]).toEqual({
      id: "leg",
      sourceNormalized: "walmart",
      canonicalPayee: "Walmart",
    })
  })

  it("falls back to legacy POST body without privacy key", async () => {
    const body = await preparePayeeAliasUpsertBody(
      "Costco",
      "Costco Wholesale",
      async (p) => p,
      null,
    )
    expect(body).toEqual({
      sourceLabel: "Costco",
      canonicalPayee: "Costco Wholesale",
    })
  })
})