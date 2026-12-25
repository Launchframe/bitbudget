// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from "vitest"

const KEY_B64 = Buffer.alloc(32, 7).toString("base64")

describe("app-token-encrypt", () => {
  beforeEach(() => {
    process.env.APP_DATA_ENCRYPTION_KEY = KEY_B64
  })

  afterEach(() => {
    delete process.env.APP_DATA_ENCRYPTION_KEY
  })

  it("round-trips OAuth tokens as enc:v1 ciphertext", async () => {
    const { encryptOAuthTokenAtRest, decryptOAuthTokenAtRest, looksLikeAppEncryptedToken } =
      await import("@/lib/app-token-encrypt")
    const enc = encryptOAuthTokenAtRest("ya29.secret-token")
    expect(enc).not.toBeNull()
    expect(enc!.startsWith("enc:v1:")).toBe(true)
    expect(looksLikeAppEncryptedToken(enc!)).toBe(true)
    expect(decryptOAuthTokenAtRest(enc!)).toBe("ya29.secret-token")
  })

  it("encrypts plaintext that merely starts with enc:v1:", async () => {
    const { encryptOAuthTokenAtRest, decryptOAuthTokenAtRest } = await import(
      "@/lib/app-token-encrypt"
    )
    const fake = "enc:v1:not-a-real-ciphertext"
    const enc = encryptOAuthTokenAtRest(fake)
    expect(enc).not.toBe(fake)
    expect(enc!.startsWith("enc:v1:")).toBe(true)
    expect(decryptOAuthTokenAtRest(enc!)).toBe(fake)
  })

  it("returns legacy plaintext unchanged when not enc:v1", async () => {
    const { decryptOAuthTokenAtRest } = await import("@/lib/app-token-encrypt")
    expect(decryptOAuthTokenAtRest("legacy-plaintext-token")).toBe("legacy-plaintext-token")
  })
})