import { describe, expect, it } from "vitest"
import {
  excludeFromMainHistoryForCreate,
  normalizeTransactionSourceForCreate,
} from "@/lib/transaction-create-validation"

describe("excludeFromMainHistoryForCreate", () => {
  it("defaults manual creates to visible in main history", () => {
    expect(excludeFromMainHistoryForCreate("manual", undefined)).toBe(false)
    expect(excludeFromMainHistoryForCreate("manual", null)).toBe(false)
  })

  it("allows skip-rule manual creates to hide from main history", () => {
    expect(excludeFromMainHistoryForCreate("manual", true)).toBe(true)
    expect(excludeFromMainHistoryForCreate("manual", false)).toBe(false)
  })

  it("forces round_up and surplus_sweep legs hidden regardless of client flag", () => {
    expect(excludeFromMainHistoryForCreate("round_up", false)).toBe(true)
    expect(excludeFromMainHistoryForCreate("round_up", undefined)).toBe(true)
    expect(excludeFromMainHistoryForCreate("surplus_sweep", false)).toBe(true)
  })

  it("rejects non-boolean exclude flags", () => {
    expect(excludeFromMainHistoryForCreate("manual", "true")).toEqual({
      error: "excludeFromMainHistory must be a boolean",
    })
  })
})

describe("normalizeTransactionSourceForCreate", () => {
  it("defaults to manual and accepts client post sources", () => {
    expect(normalizeTransactionSourceForCreate(undefined)).toBe("manual")
    expect(normalizeTransactionSourceForCreate("round_up")).toBe("round_up")
  })

  it("rejects unknown sources", () => {
    expect(normalizeTransactionSourceForCreate("csv_import")).toEqual({ error: "Invalid source" })
  })
})