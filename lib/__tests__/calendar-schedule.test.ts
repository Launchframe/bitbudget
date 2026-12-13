// @vitest-environment node
import { describe, expect, it } from "vitest"
import {
  addCalendarMonthsUtc,
  defaultMonthDayAnchorFromDate,
  lastDayOfMonthUtc,
  monthDayAnchorFromPaydayDay,
  PAYDAY_LAST_OF_MONTH_SENTINEL,
  resolveMonthDayUtc,
} from "@/lib/calendar-schedule"

describe("lastDayOfMonthUtc", () => {
  it("returns 31 / 28 / 30 for Jan Feb Apr 2026", () => {
    expect(lastDayOfMonthUtc(2026, 0)).toBe(31)
    expect(lastDayOfMonthUtc(2026, 1)).toBe(28)
    expect(lastDayOfMonthUtc(2026, 3)).toBe(30)
  })

  it("returns 29 for Feb 2024 leap year", () => {
    expect(lastDayOfMonthUtc(2024, 1)).toBe(29)
  })
})

describe("resolveMonthDayUtc", () => {
  it("clamps absolute day 30 into February", () => {
    expect(resolveMonthDayUtc(2026, 1, { kind: "day_of_month", day: 30 })).toBe(28)
    expect(resolveMonthDayUtc(2024, 1, { kind: "day_of_month", day: 30 })).toBe(29)
  })

  it("relative 0 is last day; relative 1 is second-to-last", () => {
    expect(resolveMonthDayUtc(2026, 0, { kind: "days_before_month_end", n: 0 })).toBe(31)
    expect(resolveMonthDayUtc(2026, 0, { kind: "days_before_month_end", n: 1 })).toBe(30)
    expect(resolveMonthDayUtc(2026, 1, { kind: "days_before_month_end", n: 0 })).toBe(28)
    expect(resolveMonthDayUtc(2026, 1, { kind: "days_before_month_end", n: 1 })).toBe(27)
  })
})

describe("addCalendarMonthsUtc absolute day_of_month 30", () => {
  const anchor = { kind: "day_of_month" as const, day: 30 }
  const jan30 = new Date(Date.UTC(2026, 0, 30, 12, 0, 0))

  it("Jan 30 → Feb 28 → Mar 30 (no anchor drift)", () => {
    const feb = addCalendarMonthsUtc(jan30, 1, anchor)
    expect(feb.toISOString()).toBe("2026-02-28T12:00:00.000Z")
    const mar = addCalendarMonthsUtc(feb, 1, anchor)
    expect(mar.toISOString()).toBe("2026-03-30T12:00:00.000Z")
  })

  it("leap year Feb gets 29", () => {
    const jan30Leap = new Date(Date.UTC(2024, 0, 30, 12, 0, 0))
    const feb = addCalendarMonthsUtc(jan30Leap, 1, anchor)
    expect(feb.toISOString()).toBe("2024-02-29T12:00:00.000Z")
  })
})

describe("addCalendarMonthsUtc absolute day_of_month 31", () => {
  const anchor = { kind: "day_of_month" as const, day: 31 }
  const jan31 = new Date(Date.UTC(2026, 0, 31, 12, 0, 0))

  it("Jan 31 → Feb 28 → Mar 31 (snap back after short month)", () => {
    const feb = addCalendarMonthsUtc(jan31, 1, anchor)
    expect(feb.toISOString()).toBe("2026-02-28T12:00:00.000Z")
    const mar = addCalendarMonthsUtc(feb, 1, anchor)
    expect(mar.toISOString()).toBe("2026-03-31T12:00:00.000Z")
  })

  it("Mar 31 + 1 month → Apr 30", () => {
    const mar31 = new Date(Date.UTC(2026, 2, 31, 12, 0, 0))
    expect(addCalendarMonthsUtc(mar31, 1, anchor).toISOString()).toBe("2026-04-30T12:00:00.000Z")
  })

  it("Mar 31 + 3 months → Jun 30", () => {
    const mar31 = new Date(Date.UTC(2026, 2, 31, 12, 0, 0))
    expect(addCalendarMonthsUtc(mar31, 3, anchor).toISOString()).toBe("2026-06-30T12:00:00.000Z")
  })

  it("Feb 29 2024 + 1 year → Feb 28 2025", () => {
    const feb29 = new Date(Date.UTC(2024, 1, 29, 12, 0, 0))
    expect(addCalendarMonthsUtc(feb29, 12, anchor).toISOString()).toBe("2025-02-28T12:00:00.000Z")
  })
})

describe("addCalendarMonthsUtc days_before_month_end", () => {
  it("n=0 stays on last day each month", () => {
    const anchor = { kind: "days_before_month_end" as const, n: 0 }
    const jan31 = new Date(Date.UTC(2026, 0, 31, 12, 0, 0))
    const feb = addCalendarMonthsUtc(jan31, 1, anchor)
    expect(feb.toISOString()).toBe("2026-02-28T12:00:00.000Z")
    const mar = addCalendarMonthsUtc(feb, 1, anchor)
    expect(mar.toISOString()).toBe("2026-03-31T12:00:00.000Z")
  })

  it("n=1 is second-to-last across short months", () => {
    const anchor = { kind: "days_before_month_end" as const, n: 1 }
    const jan30 = new Date(Date.UTC(2026, 0, 30, 12, 0, 0))
    const feb = addCalendarMonthsUtc(jan30, 1, anchor)
    expect(feb.toISOString()).toBe("2026-02-27T12:00:00.000Z")
    const mar = addCalendarMonthsUtc(feb, 1, anchor)
    expect(mar.toISOString()).toBe("2026-03-30T12:00:00.000Z")
  })
})

describe("addCalendarMonthsUtc invariants", () => {
  it("does not mutate the input date", () => {
    const from = new Date(Date.UTC(2026, 0, 31, 15, 30, 45, 123))
    const before = from.getTime()
    addCalendarMonthsUtc(from, 1, { kind: "day_of_month", day: 31 })
    expect(from.getTime()).toBe(before)
  })

  it("preserves UTC clock time", () => {
    const from = new Date(Date.UTC(2026, 0, 31, 15, 30, 45, 123))
    const next = addCalendarMonthsUtc(from, 1, { kind: "day_of_month", day: 31 })
    expect(next.getUTCHours()).toBe(15)
    expect(next.getUTCMinutes()).toBe(30)
    expect(next.getUTCSeconds()).toBe(45)
    expect(next.getUTCMilliseconds()).toBe(123)
  })
})

describe("monthDayAnchorFromPaydayDay", () => {
  it("maps sentinel 32 to days_before_month_end 0", () => {
    expect(monthDayAnchorFromPaydayDay(PAYDAY_LAST_OF_MONTH_SENTINEL)).toEqual({
      kind: "days_before_month_end",
      n: 0,
    })
    expect(resolveMonthDayUtc(2026, 1, monthDayAnchorFromPaydayDay(32))).toBe(28)
    expect(resolveMonthDayUtc(2026, 2, monthDayAnchorFromPaydayDay(32))).toBe(31)
  })

  it("maps absolute payday days with clamp", () => {
    expect(monthDayAnchorFromPaydayDay(15)).toEqual({ kind: "day_of_month", day: 15 })
    expect(resolveMonthDayUtc(2026, 1, monthDayAnchorFromPaydayDay(31))).toBe(28)
  })
})

describe("defaultMonthDayAnchorFromDate", () => {
  it("uses UTC day of the date", () => {
    expect(defaultMonthDayAnchorFromDate(new Date(Date.UTC(2026, 0, 31)))).toEqual({
      kind: "day_of_month",
      day: 31,
    })
  })
})
