// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  decryptFieldAsymmetric,
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
} from "@/lib/crypto"
import { decryptPayeeAliasRows } from "@/lib/payee-alias-client"

describe("decryptPayeeAliasRows", () => {
  it("renders decrypted alias labels instead of ciphertext", () => {
    const seed = new Uint8Array(32).fill(9)
    const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
    const sealedSource = encryptFieldAsymmetric("amzn marketplace", publicKey)
    const sealedCanon = encryptFieldAsymmetric("Amazon", publicKey)
    const rows = decryptPayeeAliasRows(
      [{ sourceNormalized: sealedSource, canonicalPayee: sealedCanon }],
      secretKey,
      false,
    )
    expect(rows[0]!.sourceNormalized).toBe("amzn marketplace")
    expect(rows[0]!.canonicalPayee).toBe("Amazon")
    expect(rows[0]!.sourceNormalized).not.toEqual(sealedSource)
    decryptFieldAsymmetric(sealedCanon, secretKey)
  })
})