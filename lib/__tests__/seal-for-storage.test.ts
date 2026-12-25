// @vitest-environment node
import { describe, expect, it } from "vitest"
import { sealForStorage } from "@/lib/seal-for-storage"
import { PrivacyKeyLockedError } from "@/lib/privacy-key-locked-error"
import { generateKeyPairFromSeed, looksLikeAsymmetricCiphertext } from "@/lib/crypto"

describe("sealForStorage", () => {
  it("throws when encryption is required and key is locked", () => {
    expect(() =>
      sealForStorage("Payee Name", { accountUsesEncryption: true, publicKey: null }),
    ).toThrow(PrivacyKeyLockedError)
  })

  it("seals plaintext when unlocked", () => {
    const { publicKey } = generateKeyPairFromSeed(new Uint8Array(32).fill(2))
    const sealed = sealForStorage("Alias", { accountUsesEncryption: true, publicKey })
    expect(looksLikeAsymmetricCiphertext(sealed)).toBe(true)
  })

  it("returns plaintext for legacy accounts without wrapped key", () => {
    expect(sealForStorage("Plain", { accountUsesEncryption: false, publicKey: null })).toBe("Plain")
  })
})