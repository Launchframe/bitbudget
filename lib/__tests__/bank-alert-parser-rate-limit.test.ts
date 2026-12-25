import { describe, expect, it, vi } from "vitest"
import { parseBankAlertText } from "@/lib/bank-alert-parser"

describe("parseBankAlertText", () => {
  it("does not call OpenAI or outbound fetch", async () => {
    const fetchSpy = vi.spyOn(globalThis, "fetch")
    await parseBankAlertText("Debit purchase $12.34 at COFFEE SHOP on 12/25/2026")
    expect(fetchSpy).not.toHaveBeenCalled()
    fetchSpy.mockRestore()
  })
})