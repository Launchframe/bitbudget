// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  decryptEnvelopeNameForDisplay,
  withSystemSavingsDraftForSync,
} from "@/lib/onboarding-envelope-display"
import { buildEnvelopeSyncPayload } from "@/lib/envelope-sync-client"
import { encryptFieldAsymmetric, generateKeyPairFromSeed } from "@/lib/crypto"
import { looksLikeAsymmetricCiphertext } from "@/lib/crypto"
import { RESERVED_SAVINGS_ENVELOPE_NAME } from "@/lib/constants"

describe("onboarding envelope sync/display", () => {
  const seed = new Uint8Array(32).fill(11)
  const { publicKey, secretKey } = generateKeyPairFromSeed(seed)

  it("buildEnvelopeSyncPayload seals Savings envelope name", async () => {
    const rows = await buildEnvelopeSyncPayload(
      [
        {
          id: "sav1",
          name: RESERVED_SAVINGS_ENVELOPE_NAME,
          color: "#22C55E",
          monthlyAllotment: 0,
        },
      ],
      { secretKey, publicKey, accountUsesEncryption: true },
    )
    expect(rows[0]!.nameHash).toMatch(/^[a-f0-9]{64}$/)
    expect(looksLikeAsymmetricCiphertext(rows[0]!.name)).toBe(true)
  })

  it("decryptEnvelopeNameForDisplay returns plaintext", () => {
    const sealed = encryptFieldAsymmetric("Rent", publicKey)
    expect(decryptEnvelopeNameForDisplay(sealed, secretKey)).toBe("Rent")
  })

  it("withSystemSavingsDraftForSync appends Savings for sync", () => {
    type Draft = {
      id?: string
      name: string
      color: string
      monthlyAllotment: number
    }
    const out = withSystemSavingsDraftForSync<Draft>(
      [{ name: "Rent", color: "#F7931A", monthlyAllotment: 100 }],
      { id: "sav", color: "#22C55E", icon: null },
    )
    expect(out).toHaveLength(2)
    expect(out[1]!.name).toBe(RESERVED_SAVINGS_ENVELOPE_NAME)
    expect(out[1]!.id).toBe("sav")
  })
})