import { afterEach, describe, expect, it, vi } from "vitest"

async function loadPlaidModule() {
  vi.resetModules()
  return import("@/lib/plaid")
}

describe("plaid config", () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it("does not throw on import when creds are missing in NODE_ENV=production", async () => {
    vi.stubEnv("NODE_ENV", "production")
    vi.stubEnv("PLAID_ENV", "production")
    vi.stubEnv("PLAID_CLIENT_ID", "")
    vi.stubEnv("PLAID_SECRET_PRODUCTION", "")

    await expect(loadPlaidModule()).resolves.toMatchObject({
      isPlaidConfigured: expect.any(Function),
    })
  })

  it("defaults PLAID_ENV to sandbox", async () => {
    vi.stubEnv("PLAID_ENV", "")
    const { getPlaidEnv } = await loadPlaidModule()
    expect(getPlaidEnv()).toBe("sandbox")
  })

  it("selects production secret with legacy PLAID_SECRET fallback", async () => {
    vi.stubEnv("PLAID_ENV", "production")
    vi.stubEnv("PLAID_SECRET_PRODUCTION", "")
    vi.stubEnv("PLAID_SECRET", "legacy-prod-secret")
    const { getPlaidSecret } = await loadPlaidModule()
    expect(getPlaidSecret()).toBe("legacy-prod-secret")
  })

  it("selects sandbox secret with legacy fallback", async () => {
    vi.stubEnv("PLAID_ENV", "sandbox")
    vi.stubEnv("PLAID_SECRET_SANDBOX", "")
    vi.stubEnv("PLAID_SECRET", "legacy-sandbox")
    const { getPlaidSecret } = await loadPlaidModule()
    expect(getPlaidSecret()).toBe("legacy-sandbox")
  })

  it("uses development credentials (distinct from sandbox secret vars)", async () => {
    vi.stubEnv("PLAID_ENV", "development")
    vi.stubEnv("PLAID_SECRET_DEVELOPMENT", "dev-secret")
    vi.stubEnv("PLAID_SECRET_SANDBOX", "sandbox-only")
    const { getPlaidEnv, getPlaidSecret } = await loadPlaidModule()
    expect(getPlaidEnv()).toBe("development")
    expect(getPlaidSecret()).toBe("dev-secret")
  })

  it("isPlaidConfigured requires client id and secret", async () => {
    vi.stubEnv("PLAID_ENV", "sandbox")
    vi.stubEnv("PLAID_CLIENT_ID", "cid")
    vi.stubEnv("PLAID_SECRET_SANDBOX", "sec")
    const { isPlaidConfigured } = await loadPlaidModule()
    expect(isPlaidConfigured()).toBe(true)

    vi.stubEnv("PLAID_CLIENT_ID", "")
    vi.resetModules()
    const mod2 = await loadPlaidModule()
    expect(mod2.isPlaidConfigured()).toBe(false)
  })
})