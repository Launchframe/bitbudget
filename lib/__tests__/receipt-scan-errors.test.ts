import { describe, expect, it } from "vitest"
import { receiptScanHttpStatus } from "../receipt-scan-errors"

describe("receiptScanHttpStatus", () => {
  it("maps parse failures to 422", () => {
    expect(receiptScanHttpStatus(new Error("Could not parse response."))).toBe(422)
  })

  it("maps OpenAI failures to 502", () => {
    expect(receiptScanHttpStatus(new Error("OpenAI API error: 400"))).toBe(502)
  })
})