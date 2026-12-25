// @vitest-environment node
import { describe, expect, it } from "vitest"
import { encryptFieldAsymmetric, generateKeyPairFromSeed } from "@/lib/crypto"
import { assertPlaintextLabelLength, SEALED_LABEL_MAX_LEN } from "@/lib/sealed-field-limits"
import { buildEncryptedPayeeAliasBody } from "@/lib/payee-alias-payload"
import { deriveLookupHmacKeyBytes } from "@/lib/label-lookup-hash"
import { hashStoredLabelKey } from "@/lib/client-sensitive-field"
import { publicKeyToHex } from "@/lib/crypto"
import { normalizePayeeKey } from "@/lib/payee-canonical"

describe("sealed alias length", () => {
  const seed = new Uint8Array(32).fill(2)
  const { publicKey, secretKey } = generateKeyPairFromSeed(seed)
  const pubHex = publicKeyToHex(publicKey)
  const lookup = deriveLookupHmacKeyBytes(secretKey)

  it("allows ~150 char plaintext alias after sealing under SEALED_LABEL_MAX_LEN", async () => {
    const plain = "A".repeat(150)
    assertPlaintextLabelLength(plain, "canonicalPayee")
    const body = await buildEncryptedPayeeAliasBody(
      plain,
      plain,
      async (p) => encryptFieldAsymmetric(p, publicKey),
      pubHex,
      lookup,
    )
    expect(body.canonicalPayee.length).toBeLessThanOrEqual(SEALED_LABEL_MAX_LEN)
    expect(body.sourceNormalized.length).toBeLessThanOrEqual(SEALED_LABEL_MAX_LEN)
    expect(body.sourceHash).toBe(hashStoredLabelKey(normalizePayeeKey(plain), pubHex, lookup))
  })
})