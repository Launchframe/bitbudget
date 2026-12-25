import { describe, expect, it, vi } from "vitest"
import { composeBankAlertText, parseBankAlertText } from "@/lib/bank-alert-parser"

describe("composeBankAlertText", () => {
  it("prefers explicit text", () => {
    expect(
      composeBankAlertText({ text: "full", title: "t", body: "b" }),
    ).toBe("full")
  })

  it("joins title and body", () => {
    expect(composeBankAlertText({ title: "Debit", body: "$1.00" })).toBe("Debit\n$1.00")
  })

  it("returns null when empty", () => {
    expect(composeBankAlertText({})).toBeNull()
  })
})

describe("parseBankAlertText", () => {
  it("parses alerts locally without calling fetch", async () => {
    const fetchSpy = vi.fn()
    vi.stubGlobal("fetch", fetchSpy)
    delete process.env.OPENAI_API_KEY

    const parsed = await parseBankAlertText("Debit $8.50 at AMAZON MKTPL on 03/04/2026")
    expect(parsed).toEqual({
      payee: expect.stringMatching(/amazon/i),
      amount: 8.5,
      date: "2026-03-04",
    })
    expect(fetchSpy).not.toHaveBeenCalled()
    vi.unstubAllGlobals()
  })
})
