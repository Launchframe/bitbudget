// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  hashPayeeForMapping,
  hashPayeeForUser,
  hashPayeeLegacy,
  payeeMatchHashesForUser,
} from "@/lib/payee-hash"

describe("payee-hash", () => {
  it("legacy SHA-256 remains stable", () => {
    expect(hashPayeeLegacy("starbucks")).toBe(hashPayeeLegacy("starbucks"))
    expect(hashPayeeLegacy("starbucks")).not.toBe(hashPayeeLegacy("peets"))
  })

  it("keyed HMAC differs per user public key", () => {
    const a = hashPayeeForUser("starbucks", "pk-a")
    const b = hashPayeeForUser("starbucks", "pk-b")
    expect(a).not.toBe(b)
    expect(a).not.toBe(hashPayeeLegacy("starbucks"))
  })

  it("payeeMatchHashesForUser includes legacy and keyed digests when pubkey is set", () => {
    const hashes = payeeMatchHashesForUser("Starbucks", "user-pubkey-hex")
    expect(hashes.length).toBeGreaterThan(1)
    expect(hashes).toContain(hashPayeeLegacy("starbucks"))
    expect(hashes).toContain(hashPayeeForUser("starbucks", "user-pubkey-hex"))
  })

  it("hashPayeeForMapping uses HMAC when public key is present", () => {
    expect(hashPayeeForMapping("test", "pk")).toBe(hashPayeeForUser("test", "pk"))
    expect(hashPayeeForMapping("test", null)).toBe(hashPayeeLegacy("test"))
  })
})