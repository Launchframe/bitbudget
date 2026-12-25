// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest"

const TEST_KEY_B64 = Buffer.alloc(32, 7).toString("base64")

describe("server-token-crypto", () => {
  beforeEach(() => {
    vi.resetModules()
    vi.unstubAllEnvs()
    process.env.PLAID_TOKEN_ENCRYPTION_KEY = TEST_KEY_B64
    process.env.NODE_ENV = "test"
  })

  it("round-trips AEAD encrypt/decrypt", async () => {
    const { encryptServerSecret, decryptServerSecret } = await import("@/lib/server-token-crypto")
    const plain = "access-sandbox-abc123"
    const enc = encryptServerSecret(plain)
    expect(enc).toMatch(/^enc:v1:/)
    expect(decryptServerSecret(enc)).toBe(plain)
  })

  it("detects tampering", async () => {
    const { encryptServerSecret, decryptServerSecret } = await import("@/lib/server-token-crypto")
    const enc = encryptServerSecret("token-value")
    const corrupted = `${enc.slice(0, -2)}XX`
    expect(() => decryptServerSecret(corrupted)).toThrow()
  })

  it("passes through legacy plaintext tokens during rollout", async () => {
    const { decryptServerSecret } = await import("@/lib/server-token-crypto")
    expect(decryptServerSecret("access-sandbox-legacy")).toBe("access-sandbox-legacy")
  })

  it("fail-closed in production when encryption key is missing", async () => {
    delete process.env.PLAID_TOKEN_ENCRYPTION_KEY
    vi.stubEnv("NODE_ENV", "production")
    const { encryptServerSecret } = await import("@/lib/server-token-crypto")
    expect(() => encryptServerSecret("token")).toThrow(/PLAID_TOKEN_ENCRYPTION_KEY/i)
  })
})