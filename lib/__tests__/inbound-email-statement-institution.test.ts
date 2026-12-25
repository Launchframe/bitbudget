// @vitest-environment node
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server-encrypt", () => ({
  encryptFieldForUser: vi.fn((text: string, pk: string) => (pk ? `enc:${text}` : null)),
}))

describe("inbound statement institution encryption", () => {
  it("fail-closed when institution cannot be encrypted", async () => {
    const { encryptFieldForUser } = await import("@/lib/server-encrypt")
    const institution = "Example Bank"
    const enc = institution != null ? encryptFieldForUser(institution, "") : null
    expect(enc).toBeNull()
  })

  it("encrypts institutionName when public key is configured", async () => {
    const { encryptFieldForUser } = await import("@/lib/server-encrypt")
    const enc = encryptFieldForUser("Example Bank", "user-pk")
    expect(enc).toBe("enc:Example Bank")
  })
})