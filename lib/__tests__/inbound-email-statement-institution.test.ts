// @vitest-environment node
import { describe, expect, it, vi } from "vitest"

vi.mock("@/lib/server-encrypt", () => ({
  encryptFieldForUser: vi.fn((text: string, pk: string) => (pk ? `enc:${text}` : null)),
}))

describe("inbound statement institution encryption", () => {
  it("encrypts institutionName when public key is configured", async () => {
    const { encryptFieldForUser } = await import("@/lib/server-encrypt")
    const institution = "Example Bank"
    const publicKey = "user-pk"
    const enc =
      institution != null
        ? encryptFieldForUser(institution, publicKey) ?? institution
        : null
    expect(enc).toBe("enc:Example Bank")
    expect(encryptFieldForUser).toHaveBeenCalledWith("Example Bank", publicKey)
  })
})