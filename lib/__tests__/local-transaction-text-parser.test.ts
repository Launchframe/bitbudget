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

  it("parses 7-Eleven purchase with slash date beside amount", () => {
    const out = parseLocalTransactionText(
      "Debit card purchase of $4.50 at 7-ELEVEN 12/22/2026",
    )
    expect(out?.amount).toBe(4.5)
    expect(out?.payee.toLowerCase()).toBe("7-eleven")
    expect(out?.date).toBe("2026-12-22")
  })

  it("parses Apple bill with card number and slash date", () => {
    const out = parseLocalTransactionText(
      "Card 4321 purchase $9.99 APPLE.COM/BILL 12/23/2026",
    )
    expect(out?.amount).toBe(9.99)
    expect(out?.payee.toLowerCase()).toBe("apple.com/bill")
    expect(out?.date).toBe("2026-12-23")
  })

  it("strips leading to from payment autopay merchant", () => {
    const out = parseLocalTransactionText(
      "Payment of $150.00 to CHASE CREDIT CRD AUTOPAY",
    )
    expect(out?.amount).toBe(150)
    expect(out?.payee.toLowerCase()).not.toMatch(/^\s*to\b/)
    expect(["chase credit crd autopay", "credit crd autopay"]).toContain(
      out?.payee.toLowerCase(),
    )
  })

  it("parses trader joes with store number without hash tail", () => {
    const out = parseLocalTransactionText(
      "Purchase of $15.00 at TRADER JOE'S #123 pending",
    )
    expect(out?.amount).toBe(15)
    expect(out?.payee.toLowerCase()).toBe("trader joe's")
  })
})

describe("extractPayeeFromText", () => {
  it("strips embedded slash dates from merchant-only alerts", () => {
    expect(extractPayeeFromText("7-ELEVEN 12/22/2026", 4.5)?.toLowerCase()).toBe("7-eleven")
  })

  it("parses merchant when amount and slash date are both present", () => {
    expect(
      parseLocalTransactionText("7-ELEVEN $4.50 12/22/2026")?.payee.toLowerCase(),
    ).toBe("7-eleven")
    expect(parseLocalTransactionText("7-ELEVEN $4.50 12/22/2026")?.amount).toBe(4.5)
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