import { describe, expect, it } from "vitest"
import { calendarMonthKeyFromDate, periodBoundsCalendarMonth } from "@/lib/transaction-dates"
import { getMonthKey } from "@/lib/data"

describe("calendar month alignment", () => {
  it("getMonthKey matches ISO instant local calendar, not UTC prefix", () => {
    const txn = "2026-10-01T03:00:00.000Z"
    expect(txn.startsWith("2026-10")).toBe(true)
    const prevTz = process.env.TZ
    process.env.TZ = "America/New_York"
    try {
      expect(getMonthKey(txn)).toBe("2026-09")
    } finally {
      if (prevTz === undefined) delete process.env.TZ
      else process.env.TZ = prevTz
    }
  })

  it("periodBoundsCalendarMonth uses local noon anchors", () => {
    const bounds = periodBoundsCalendarMonth("2026-06")!
    expect(bounds.start.toISOString()).toContain("2026-06-01")
    expect(bounds.end.toISOString()).toContain("2026-07-01")
  })

  it("calendarMonthKeyFromDate uses transaction calendar day", () => {
    const d = new Date("2026-06-15T12:00:00")
    expect(calendarMonthKeyFromDate(d)).toBe("2026-06")
  })
})