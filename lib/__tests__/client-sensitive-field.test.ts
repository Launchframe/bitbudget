// @vitest-environment node
import { describe, expect, it } from "vitest"
import { encryptFieldAsymmetric, generateKeyPairFromSeed, publicKeyToHex } from "@/lib/crypto"
import {
  assertClientEncryptedString,
  hashStoredLabelKey,
  isClientEncryptionRequired,
  parseEncryptedTagsJson,
  sealTagsForStorage,
} from "@/lib/client-sensitive-field"

describe("client-sensitive-field", () => {
  const seed = new Uint8Array(32).fill(7)
  const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
  const pubHex = publicKeyToHex(publicKey)

  it("hashStoredLabelKey is stable and keyed when public key is present", () => {
    const a = hashStoredLabelKey("Groceries", pubHex)
    const b = hashStoredLabelKey("Groceries", pubHex)
    expect(a).toBe(b)
    expect(a).not.toBe(hashStoredLabelKey("Groceries", null))
  })

  it("assertClientEncryptedString rejects plaintext when encryption is required", () => {
    expect(() =>
      assertClientEncryptedString("Trader Joe's", {
        userHasEncryption: true,
        field: "payee",
      }),
    ).toThrow(/client-encrypted/i)
    const sealed = encryptFieldAsymmetric("Trader Joe's", publicKey)
    expect(() =>
      assertClientEncryptedString(sealed, { userHasEncryption: true, field: "payee" }),
    ).not.toThrow()
    expect(() =>
      assertClientEncryptedString("plain", { userHasEncryption: false, field: "payee" }),
    ).not.toThrow()
  })

  it("sealTagsForStorage round-trips tag names", () => {
    const sealed = sealTagsForStorage(["Food", "Trip"], publicKey)
    expect(sealed).not.toBe('["Food","Trip"]')
    const tags = parseEncryptedTagsJson(sealed, secretKey)
    expect(tags).toEqual(["Food", "Trip"])
  })

  it("isClientEncryptionRequired when wrapped privacy key exists", () => {
    expect(isClientEncryptionRequired({ encryptedPrivacyKey: "x", publicKey: pubHex })).toBe(true)
    expect(isClientEncryptionRequired({ encryptedPrivacyKey: null, publicKey: pubHex })).toBe(false)
  })
})