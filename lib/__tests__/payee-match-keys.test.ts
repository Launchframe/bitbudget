import { describe, expect, it } from "vitest"
import {
  buildPayeeMatchKeys,
  expandMerchantAbbreviations,
  levenshteinDistance,
  stripStatementPrefixes,
} from "@/lib/payee-match-keys"
import { collapsePayeeSoftKey } from "@/lib/payee-canonical"

describe("levenshteinDistance", () => {
  it("returns 0 for identical strings", () => {
    expect(levenshteinDistance("chipotle", "chipotle")).toBe(0)
  })

  it("returns 1 for single-character typos", () => {
    expect(levenshteinDistance("chipotle", "chipotl")).toBe(1)
  })
})

describe("buildPayeeMatchKeys", () => {
  it("maps AMZN marketplace strings toward amazon keys", () => {
    const { matchKeys } = buildPayeeMatchKeys("AMZN Mktp US*123")
    expect(matchKeys.some((k) => k.includes("amazon"))).toBe(true)
  })

  it("merges Wal-Mart statement variants with Walmart", () => {
    const a = buildPayeeMatchKeys("WAL-MART #1234").matchKeys
    const b = buildPayeeMatchKeys("Wal-Mart").matchKeys
    expect(a.some((k) => b.includes(k))).toBe(true)
    expect(collapsePayeeSoftKey("WALMART")).toBe("walmart")
    expect(a).toContain("walmart")
  })

  it("strips SQ and TST prefixes", () => {
    expect(stripStatementPrefixes("SQ *BLUE BOTTLE")).toBe("BLUE BOTTLE")
    expect(stripStatementPrefixes("TST* CHIPOTLE")).toBe("CHIPOTLE")
    const keys = buildPayeeMatchKeys("SQ *BLUE BOTTLE").matchKeys
    expect(keys.some((k) => k.includes("blue") && k.includes("bottle"))).toBe(true)
  })
})

describe("expandMerchantAbbreviations", () => {
  it("expands amzn to amazon", () => {
    expect(expandMerchantAbbreviations("amzn")).toBe("amazon")
  })
})