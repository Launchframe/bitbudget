import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { WalletClientError, walletRequest } from "@/lib/wallet/client-http"

function jsonResponse(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  })
}

beforeEach(() => {
  vi.stubGlobal("location", { origin: "http://localhost:3001" })
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("walletRequest error parsing", () => {
  it("preserves passphrase lock retry metadata from the API", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(429, {
      error: {
        code: "passphrase-locked",
        lockedUntil: "2026-06-01T12:30:00.000Z",
        retryAfterSeconds: 45.2,
      },
    })))
    await expect(walletRequest("/api/wallets/w1/spend-passphrase", { check: true, passphrase: "wrong" })).rejects.toMatchObject({
      code: "passphrase-locked",
      lockedUntil: "2026-06-01T12:30:00.000Z",
      retryAfterSeconds: 46,
    } satisfies Partial<WalletClientError>)
  })

  it("ignores malformed retry fields", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse(403, {
      error: { code: "share-c-rejected", retryAfterSeconds: -1, lockedUntil: "not-a-date" },
    })))
    await expect(walletRequest("/api/wallets/w1/repair/prove-share-c", {})).rejects.toMatchObject({
      code: "share-c-rejected",
      retryAfterSeconds: undefined,
      lockedUntil: undefined,
    })
  })
})