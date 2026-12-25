import { describe, expect, it } from "vitest"
import { parseVoiceTranscriptLocal } from "@/lib/voice-transcript-parser"
import {
  envelopeNameWordBoundaryRegex,
  extractPayeeFromText,
  matchEnvelopeNameInText,
  parseLocalTransactionText,
} from "@/lib/local-transaction-text-parser"

describe("parseLocalTransactionText — bank alerts", () => {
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

  it("parses credit payroll deposit", () => {
    const out = parseLocalTransactionText("credited $1,200.00 by PAYROLL ACME")
    expect(out?.amount).toBe(1200)
    expect(out?.payee.toLowerCase()).toBe("payroll acme")
  })

  it("parses chase purchase merchant tail", () => {
    const out = parseLocalTransactionText("Chase card 1234 purchase $9.99 APPLE.COM/BILL")
    expect(out?.amount).toBe(9.99)
    expect(out?.payee.toUpperCase()).toBe("APPLE.COM/BILL")
  })

  it.each([
    "Debit $8.00 from TST* TACO SHOP posted",
    "$8.00 from TST* TACO SHOP posted",
  ])("parses TST* merchant from bank alert: %s", (alert) => {
    const out = parseLocalTransactionText(alert)
    expect(out?.amount).toBe(8)
    expect(out?.payee.toLowerCase()).toBe("taco shop")
  })

  it("parses credited payroll with date and account boilerplate", () => {
    const out = parseLocalTransactionText(
      "Your account was credited $1,200.00 by PAYROLL ACME on 12/24/2026",
    )
    expect(out?.amount).toBe(1200)
    expect(out?.payee.toLowerCase()).toBe("payroll acme")
    expect(out?.date).toBe("2026-12-24")
  })
})

describe("extractPayeeFromText", () => {
  it("strips embedded slash dates from merchant-only alerts", () => {
    expect(extractPayeeFromText("7-ELEVEN 12/22/2026", 4.5)?.toLowerCase()).toBe("7-eleven")
  })
})

describe("parseVoiceTranscriptLocal — spoken amounts", () => {
  const envelopes = [{ id: "env_grocery", name: "Groceries" }]

  it.each([
    ["coffee five dollars", 5],
    ["lunch at Chipotle 14 dollars", 14],
    ["uber 18.50", 18.5],
    ["groceries 85", 85],
    ["spent twelve dollars at Starbucks", 12],
  ])("parses %s", (transcript, amount) => {
    const parsed = parseVoiceTranscriptLocal(transcript, {
      clientToday: "2026-08-01",
      envelopes,
    })
    expect(parsed.amount).toBe(amount)
    expect(parsed.payee.length).toBeGreaterThan(0)
    expect(parsed.payee.toLowerCase()).not.toMatch(/\bdollars?\b/)
  })
})

describe("matchEnvelopeNameInText — word boundaries", () => {
  const envelopes = [
    { id: "gas", name: "Gas" },
    { id: "car", name: "Car" },
    { id: "g1", name: "Groceries" },
  ]

  it("does not substring-match Gas inside Las Vegas", () => {
    expect(matchEnvelopeNameInText("dinner in Las Vegas", envelopes)).toBeNull()
  })

  it("does not substring-match Car inside carrot", () => {
    expect(matchEnvelopeNameInText("buy carrot", envelopes)).toBeNull()
  })

  it("matches whole-word envelope names", () => {
    expect(matchEnvelopeNameInText("fill up Gas today", envelopes)?.id).toBe("gas")
    expect(matchEnvelopeNameInText("payment for Car wash", envelopes)?.id).toBe("car")
  })

  it("uses regex word boundaries for multi-word names", () => {
    expect(envelopeNameWordBoundaryRegex("Dining Out").test("dining out tonight")).toBe(true)
    expect(envelopeNameWordBoundaryRegex("Dining Out").test("out dining")).toBe(false)
  })
})