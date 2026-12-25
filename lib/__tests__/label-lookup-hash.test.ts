// @vitest-environment node
import { describe, expect, it } from "vitest"
import { generateKeyPairFromSeed, publicKeyToHex } from "@/lib/crypto"
import {
  deriveLookupHmacKeyBytes,
  hashLabelWithLookupKeyBytes,
  labelLookupDigestVariants,
} from "@/lib/label-lookup-hash"
import { hashPayeeForUser } from "@/lib/payee-hash"

describe("label-lookup-hash", () => {
  const seed = new Uint8Array(32).fill(9)
  const secretKey = seed
  const pubHex = publicKeyToHex(generateKeyPairFromSeed(seed).publicKey)

  it("secret-derived digest differs from public-key HMAC", () => {
    const lookup = deriveLookupHmacKeyBytes(secretKey)
    const secretDigest = hashLabelWithLookupKeyBytes("Groceries", lookup)
    const pubDigest = hashPayeeForUser("Groceries", pubHex)
    expect(secretDigest).not.toBe(pubDigest)
  })

  it("labelLookupDigestVariants includes secret, public, and legacy digests", () => {
    const lookup = deriveLookupHmacKeyBytes(secretKey)
    const variants = labelLookupDigestVariants("Food", {
      lookupKeyBytes: lookup,
      userPublicKeyHex: pubHex,
    })
    expect(variants.length).toBeGreaterThanOrEqual(3)
    expect(new Set(variants).size).toBe(variants.length)
  })
})