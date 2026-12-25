// @vitest-environment node
import { describe, expect, it } from "vitest"
import { applyPlaintextNameToSealedRow } from "@/lib/client-sensitive-field"
import { encryptFieldAsymmetric, generateKeyPairFromSeed } from "@/lib/crypto"

describe("applyPlaintextNameToSealedRow", () => {
  it("keeps plaintext name in client state after create", () => {
    const { publicKey } = generateKeyPairFromSeed(new Uint8Array(32).fill(4))
    const sealed = encryptFieldAsymmetric("Groceries", publicKey)
    const serverRow = { id: "e1", name: sealed }
    const display = applyPlaintextNameToSealedRow(serverRow, "Groceries")
    expect(display.name).toBe("Groceries")
    expect(display.name).not.toBe(sealed)
  })
})