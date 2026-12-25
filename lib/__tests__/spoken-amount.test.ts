import { describe, expect, it } from "vitest"
import { extractBestAmountMatch, parseSpokenIntegerPhrase } from "@/lib/spoken-amount"

describe("parseSpokenIntegerPhrase", () => {
  it("parses compound numbers", () => {
    expect(parseSpokenIntegerPhrase("twenty five")).toBe(25)
    expect(parseSpokenIntegerPhrase("twelve")).toBe(12)
    expect(parseSpokenIntegerPhrase("ninety nine")).toBe(99)
  })
})

describe("extractBestAmountMatch — voice phrasing", () => {
  it.each([
    ["coffee five dollars", 5],
    ["lunch at Chipotle 14 dollars", 14],
    ["uber 18.50", 18.5],
    ["groceries 85", 85],
    ["spent twelve dollars at Starbucks", 12],
    ["fifteen fifty at the cafe", 15.5],
    ["five dollars and fifty cents for tips", 5.5],
  ])("%s -> %s", (phrase, amount) => {
    const m = extractBestAmountMatch(phrase)
    expect(m?.amount).toBe(amount)
  })

  it("does not treat ISO date fragments as amounts", () => {
    expect(extractBestAmountMatch("purchase on 2026-01-02")).toBeNull()
  })
})