// @vitest-environment node
import { describe, expect, it } from "vitest"
import { requireActiveEncryptionKey } from "@/lib/require-active-encryption-key"
import { PrivacyKeyLockedError } from "@/lib/privacy-key-locked-error"
import { generateKeyPairFromSeed } from "@/lib/crypto"

describe("requireActiveEncryptionKey", () => {
  it("throws when encryption is required and public key is missing", () => {
    expect(() =>
      requireActiveEncryptionKey({ accountUsesEncryption: true, publicKey: null }),
    ).toThrow(PrivacyKeyLockedError)
  })

  it("returns public key when unlocked", () => {
    const { publicKey } = generateKeyPairFromSeed(new Uint8Array(32).fill(1))
    expect(
      requireActiveEncryptionKey({ accountUsesEncryption: true, publicKey }),
    ).toBe(publicKey)
  })

  it("allows plaintext-era accounts without wrapped key", () => {
    expect(
      requireActiveEncryptionKey({ accountUsesEncryption: false, publicKey: null }),
    ).toBeNull()
  })
})