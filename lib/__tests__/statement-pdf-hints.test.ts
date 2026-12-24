import { describe, expect, it } from "vitest"
import { unsupportedStatementPdfMessage } from "../statement-pdf-hints"

describe("unsupportedStatementPdfMessage", () => {
  it("returns null for Fold statement PDF text", () => {
    const text = `Fold\nTransactions\nSettlement Date Amount Balance Merchant\n2026-01-02`
    expect(unsupportedStatementPdfMessage(text)).toBeNull()
  })

  it("guides Chase-style statement PDFs to CSV", () => {
    const text =
      "CHASE\nAccount Activity\nPosting Date Description Amount Balance\n01/02/2026 PAYEE -$10.00"
    expect(unsupportedStatementPdfMessage(text)).toMatch(/Chase/)
  })

  it("guides large generic statements away from receipt OCR", () => {
    const text =
      "Bank Statement\nAccount activity\nOpening balance $100\n" +
      "x".repeat(7_000) +
      "\nClosing balance $50"
    expect(unsupportedStatementPdfMessage(text)).toMatch(/bank statement/)
  })
})