import { describe, expect, it, vi } from "vitest"
import { priceOnDateFromHistory } from "@/lib/reference-price-lookup"

const history = [
  { date: "2026-09-01", price: 10 },
  { date: "2026-09-02", price: 12 },
  { date: "2026-09-05", price: 15 },
]
const map = Object.fromEntries(history.map((p) => [p.date, p.price]))

describe("priceOnDateFromHistory", () => {
  it("returns exact day when present", () => {
    expect(
      priceOnDateFromHistory("2026-09-02", map, history, 20, { allowBeforeFirst: false }),
    ).toBe(12)
  })

  it("uses nearest earlier close for gaps mid-series", () => {
    expect(
      priceOnDateFromHistory("2026-09-04", map, history, 20, { allowBeforeFirst: false }),
    ).toBe(12)
  })

  it("XBT: blank before first candle", () => {
    expect(
      priceOnDateFromHistory("2026-08-15", map, history, 20, { allowBeforeFirst: false }),
    ).toBe(0)
  })

  it("BTC: earliest close for dates before history", () => {
    expect(
      priceOnDateFromHistory("2026-08-15", map, history, 20, { allowBeforeFirst: true }),
    ).toBe(10)
  })

  it("BTC: empty history falls back to currentPrice", () => {
    expect(priceOnDateFromHistory("2026-09-01", {}, [], 42, { allowBeforeFirst: true })).toBe(42)
    expect(priceOnDateFromHistory("2026-09-01", {}, [], null, { allowBeforeFirst: true })).toBe(0)
  })

  it("XBT: empty history uses currentPrice only for today UTC", () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date("2026-09-01T18:00:00.000Z"))
    expect(
      priceOnDateFromHistory("2026-09-01", {}, [], 42, { allowBeforeFirst: false }),
    ).toBe(42)
    expect(
      priceOnDateFromHistory("2026-08-20", {}, [], 42, { allowBeforeFirst: false }),
    ).toBe(0)
    expect(
      priceOnDateFromHistory("2026-09-01", {}, [], null, { allowBeforeFirst: false }),
    ).toBe(0)
    vi.useRealTimers()
  })
})
