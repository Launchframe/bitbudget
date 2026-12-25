import { describe, expect, it } from "vitest"
import { WalletError } from "@/lib/wallet/server/config"
import { walletErrorPayload } from "@/lib/wallet/server/config"

describe("walletErrorPayload", () => {
  it("includes passphrase lock retry metadata", () => {
    expect(walletErrorPayload(new WalletError(429, "passphrase-locked", {
      lockedUntil: "2026-06-01T12:30:00.000Z",
      retryAfterSeconds: 120,
    }))).toEqual({
      error: {
        code: "passphrase-locked",
        lockedUntil: "2026-06-01T12:30:00.000Z",
        retryAfterSeconds: 120,
      },
    })
  })

  it("keeps legacy code-only errors for unrelated codes", () => {
    expect(walletErrorPayload(new WalletError(403, "grant-rejected"))).toEqual({
      error: { code: "grant-rejected" },
    })
  })
})