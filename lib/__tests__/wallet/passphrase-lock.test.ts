import { describe, expect, it } from "vitest"
import { passphraseLockDetails } from "@/lib/wallet/server/passphrase-lock"

describe("passphrase lock metadata", () => {
  it("returns ISO lockedUntil and positive retryAfterSeconds", () => {
    const now = Date.UTC(2026, 0, 1, 12, 0, 0)
    const unlock = now + 90_000
    expect(passphraseLockDetails(unlock, now)).toEqual({
      lockedUntil: "2026-01-01T12:01:30.000Z",
      retryAfterSeconds: 90,
    })
  })

  it("never returns zero retryAfterSeconds when still locked", () => {
    const now = 1_000_000
    expect(passphraseLockDetails(now + 500, now).retryAfterSeconds).toBe(1)
  })
})