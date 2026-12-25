// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

const KEY_B64 = Buffer.alloc(32, 9).toString("base64")

vi.mock("@/lib/app-token-encrypt", () => ({
  encryptOAuthTokenAtRest: vi.fn((v: string) => `enc:v1:${v}`),
  decryptOAuthTokenAtRest: vi.fn((v: string) =>
    v.startsWith("enc:v1:") ? v.slice("enc:v1:".length) : v,
  ),
}))

describe("connected-email-account-crypto", () => {
  beforeEach(() => {
    process.env.APP_DATA_ENCRYPTION_KEY = KEY_B64
    vi.clearAllMocks()
  })

  it("encrypts tokens before persistence", async () => {
    const { encryptConnectedEmailTokensForWrite } = await import("@/lib/connected-email-account-crypto")
    const row = encryptConnectedEmailTokensForWrite({
      accessToken: "access",
      refreshToken: "refresh",
    })
    expect(row.accessToken).toBe("enc:v1:access")
    expect(row.refreshToken).toBe("enc:v1:refresh")
  })

  it("decrypts stored tokens on read", async () => {
    const { decryptConnectedEmailTokensFromRow } = await import("@/lib/connected-email-account-crypto")
    const plain = decryptConnectedEmailTokensFromRow({
      accessToken: "enc:v1:access",
      refreshToken: "enc:v1:refresh",
    })
    expect(plain.accessToken).toBe("access")
    expect(plain.refreshToken).toBe("refresh")
  })
})