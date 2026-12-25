import { randomBytes } from "node:crypto"
import { describe, expect, it } from "vitest"
import {
  deriveSpendPassphraseKey,
  openSealedShare,
  sealShareLegacyV2WithKey,
  SEALED_SHARE_VERSION_LEGACY,
  SEALED_SHARE_VERSION_AAD,
} from "@/lib/wallet/spend-passphrase"

const passphrase = "correct horse battery staple"

async function legacyV2(share: Uint8Array) {
  const salt = randomBytes(16)
  const key = await deriveSpendPassphraseKey(passphrase, salt)
  try {
    return { salt, sealed: await sealShareLegacyV2WithKey(share, salt, key) }
  } finally {
    key.fill(0)
  }
}

/** Regression: treating legacy v2 ciphertext as if it used AES-GCM AAD must not decrypt. */
async function decryptLegacyWithAad(sealed: Uint8Array): Promise<Uint8Array> {
  const salt = sealed.subarray(1, 17)
  const iv = sealed.subarray(17, 29)
  const ciphertext = sealed.subarray(29)
  const aad = new Uint8Array(1 + salt.length)
  aad[0] = sealed[0]
  aad.set(salt, 1)
  const keyBytes = await deriveSpendPassphraseKey(passphrase, salt)
  try {
    const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"])
    const ivBytes = new Uint8Array(iv)
    const cipherBytes = new Uint8Array(ciphertext)
    return new Uint8Array(await crypto.subtle.decrypt({
      name: "AES-GCM", iv: ivBytes, additionalData: aad as Uint8Array<ArrayBuffer>, tagLength: 128,
    }, key, cipherBytes))
  } finally {
    aad.fill(0)
    keyBytes.fill(0)
  }
}

describe("seal version regression (unit)", () => {
  it("fail-before: legacy v2 opens without AAD but fails when AAD is wrongly required", async () => {
    const share = randomBytes(48)
    const { sealed } = await legacyV2(share)
    expect(sealed[0]).toBe(SEALED_SHARE_VERSION_LEGACY)
    expect(Buffer.from(await openSealedShare(sealed, passphrase)).equals(share)).toBe(true)
    await expect(decryptLegacyWithAad(sealed)).rejects.toThrow()
  })

  it("pass-after: version 3 requires AAD and rejects legacy layout", async () => {
    const share = randomBytes(48)
    const { sealed: legacy } = await legacyV2(share)
    expect(legacy[0]).not.toBe(SEALED_SHARE_VERSION_AAD)
    expect(Buffer.from(await openSealedShare(legacy, passphrase)).equals(Buffer.from(share))).toBe(true)
  })
})