import { describe, expect, it } from "vitest"
import {
  extractAmountFromText,
  extractDateFromText,
  extractPayeeFromText,
  matchEnvelopeNameInText,
  parseLocalTransactionText,
} from "@/lib/local-transaction-text-parser"

describe("parseLocalTransactionText", () => {
  it("parses typical debit notification", () => {
    const out = parseLocalTransactionText(
      "Debit card purchase $12.34 at STARBUCKS STORE 123 on 06/15/2026",
    )
    expect(out).toEqual({
      payee: "starbucks store",
      amount: 12.34,
      date: "2026-06-15",
    })
  })

  it("joins title/body style alerts", () => {
    const out = parseLocalTransactionText("Debit\n$5.00\nPurchase at LOCAL COFFEE")
    expect(out?.amount).toBe(5)
    expect(out?.payee.toLowerCase()).toContain("local coffee")
  })

  it("returns null when amount missing", () => {
    expect(parseLocalTransactionText("Purchase at Store")).toBeNull()
  })

  it("extracts ISO date when present", () => {
    expect(extractDateFromText("Alert 2026-01-02 stuff", "2026-07-01")).toBe("2026-01-02")
  })
})

describe("extractAmountFromText", () => {
  it("finds dollar amounts with commas", () => {
    expect(extractAmountFromText("Charged $1,234.56")).toBe(1234.56)
  })
})

describe("extractPayeeFromText", () => {
  it("uses at-merchant pattern", () => {
    expect(extractPayeeFromText("You spent at Target for $20", 20)?.toLowerCase()).toContain(
      "target",
    )
  })
})

describe("matchEnvelopeNameInText", () => {
  const envelopes = [
    { id: "e1", name: "Groceries" },
    { id: "e2", name: "Dining Out" },
  ]

  it("matches envelope mention in voice-style transcript", () => {
    expect(
      matchEnvelopeNameInText("spent 40 dollars on groceries envelope yesterday", envelopes),
    ).toEqual({ id: "e1", name: "Groceries" })
  })

  it("prefers longer envelope names", () => {
    expect(matchEnvelopeNameInText("dining out for 25", envelopes)?.id).toBe("e2")
  })
})