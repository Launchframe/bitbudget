// @vitest-environment node
import { describe, expect, it } from "vitest"
import { attachImportEnvelopeMaps } from "@/lib/csv-import-payload"
import { encryptFieldAsymmetric, generateKeyPairFromSeed, publicKeyToHex } from "@/lib/crypto"
import { looksLikeAsymmetricCiphertext } from "@/lib/crypto"

describe("attachImportEnvelopeMaps", () => {
  const seed = new Uint8Array(32).fill(7)
  const { publicKey, secretKey } = generateKeyPairFromSeed(seed)

  it("adds envelopeNameHashes and sealed names for encrypted CSV payloads", async () => {
    const body = await attachImportEnvelopeMaps(
      { transactions: [{ envelopeName: "Groceries" }], envelopeMapping: { Groceries: "__new__" } },
      ["Groceries"],
      {
        seedHex: "00",
        secretKey,
        publicKeyHex: publicKeyToHex(publicKey),
        encryptName: async (p) => encryptFieldAsymmetric(p, publicKey),
        accountUsesEncryption: true,
      },
    )
    expect(body.envelopeNameHashes?.groceries).toMatch(/^[a-f0-9]{64}$/)
    expect(body.envelopeSealedNames?.groceries).toBeDefined()
    expect(looksLikeAsymmetricCiphertext(body.envelopeSealedNames!.groceries)).toBe(true)
  })

  it("leaves body unchanged when encryption is off", async () => {
    const base = { transactions: [], envelopeMapping: {} }
    const out = await attachImportEnvelopeMaps(base, [], null)
    expect(out).toEqual(base)
  })
})