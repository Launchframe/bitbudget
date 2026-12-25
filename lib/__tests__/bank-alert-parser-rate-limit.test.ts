import { describe, expect, it, vi } from "vitest"

describe("parseBankAlertText — no third-party AI", () => {
  it("never calls fetch even when OPENAI_API_KEY is set", async () => {
    process.env.OPENAI_API_KEY = "test-key-should-not-be-used"
    const fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)

    const { parseBankAlertText } = await import("@/lib/bank-alert-parser")
    await parseBankAlertText("Debit $1 at Store")
    expect(fetchSpy).not.toHaveBeenCalled()

    vi.unstubAllGlobals()
    delete process.env.OPENAI_API_KEY
  })
})