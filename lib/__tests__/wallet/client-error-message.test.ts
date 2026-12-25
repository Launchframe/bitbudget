import { describe, expect, it } from "vitest"
import { walletClientErrorMessage } from "@/lib/wallet/client-error-message"
import { WalletClientError } from "@/lib/wallet/client-http"

const copy = {
  "passphrase-locked": "Too many wrong spending passphrase attempts.",
  "grant-rejected": "Approval expired.",
}

describe("walletClientErrorMessage", () => {
  it("appends retry guidance for passphrase lockouts", () => {
    const error = new WalletClientError("passphrase-locked", { retryAfterSeconds: 90 })
    expect(walletClientErrorMessage(error, copy, "fallback")).toBe(
      "Too many wrong spending passphrase attempts. Try again in 90 seconds.",
    )
  })

  it("uses fallback copy for unknown client codes", () => {
    expect(walletClientErrorMessage(new WalletClientError("share-c-rejected"), copy, "Try again.")).toBe("Try again.")
  })
})