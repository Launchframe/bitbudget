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

  it.each([
    ["groceries 120", 120],
    ["costco 250", 250],
    ["rent 1200", 1200],
    ["target 1,234.56", 1234.56],
    ["uber 18.5", 18.5],
    ["paid 3.5 dollars", 3.5],
    ["12 dollars 50 cents lunch", 12.5],
  ])("%s -> %s", (phrase, amount) => {
    expect(extractBestAmountMatch(phrase)?.amount).toBe(amount)
  })

  it.each([
    "card 1234",
    "ending in 4321",
    "12/22/2026",
    "2026-12-22",
    "trip in 2026",
    "payment on 1999",
  ])("rejects non-amount: %s", (phrase) => {
    expect(extractBestAmountMatch(phrase)).toBeNull()
  })

  it.each([
    ["7-ELEVEN $4.50 12/22/2026", 4.5],
    ["$45.00 on 12/24/2026 at Target", 45],
    ["Target $45 12/24/2026", 45],
  ])("keeps amount adjacent to slash date: %s -> %s", (phrase, amount) => {
    expect(extractBestAmountMatch(phrase)?.amount).toBe(amount)
  })
})

describe("extractBestAmountMatch — payee scrubbing via parser", () => {
  it("leaves merchant after dollars+cents phrase", async () => {
    const { parseVoiceTranscriptLocal } = await import("@/lib/voice-transcript-parser")
    const parsed = parseVoiceTranscriptLocal("12 dollars 50 cents lunch", {
      clientToday: "2026-08-01",
      envelopes: [],
    })
    expect(parsed.amount).toBe(12.5)
    expect(parsed.payee.toLowerCase()).toBe("lunch")
  })

  it("leaves merchant after comma-separated decimal", async () => {
    const { parseVoiceTranscriptLocal } = await import("@/lib/voice-transcript-parser")
    const parsed = parseVoiceTranscriptLocal("target 1,234.56", {
      clientToday: "2026-08-01",
      envelopes: [],
    })
    expect(parsed.amount).toBe(1234.56)
    expect(parsed.payee.toLowerCase()).toBe("target")
  })

  it.each([
    ["coffee $5 on 2026-01-02", "coffee", 5],
    ["$45.00 on 12/24/2026 at Target", "target", 45],
    ["Target $45 12/24/2026", "target", 45],
  ])("amount + date voice: %s", async (phrase, payee, amount) => {
    const { parseVoiceTranscriptLocal } = await import("@/lib/voice-transcript-parser")
    const parsed = parseVoiceTranscriptLocal(phrase, {
      clientToday: "2026-08-01",
      envelopes: [],
    })
    expect(parsed.amount).toBe(amount)
    expect(parsed.payee.toLowerCase()).toBe(payee)
  })
})