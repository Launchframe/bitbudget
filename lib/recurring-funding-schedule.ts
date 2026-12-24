/** Schedule helpers for `RecurringFundingRule.nextRunAt` advancement. */

import {
  addCalendarMonthsUtc,
  addUtcDays,
  defaultMonthDayAnchorFromDate,
  fundingFrequencyUsesMonthDayAnchor,
  type MonthDayAnchor,
} from "@/lib/calendar-schedule"

export const RECURRING_FUNDING_FREQUENCIES = [
  "weekly",
  "bimonthly",
  "monthly",
  "every_2mo",
  "every_3mo",
  "every_6mo",
  "annually",
] as const

export type RecurringFundingFrequency = (typeof RECURRING_FUNDING_FREQUENCIES)[number]

export function isRecurringFundingFrequency(value: string): value is RecurringFundingFrequency {
  return (RECURRING_FUNDING_FREQUENCIES as readonly string[]).includes(value)
}

export { fundingFrequencyUsesMonthDayAnchor }

/**
 * Advance `from` by one frequency step.
 * Calendar-month frequencies resolve the day from `anchor` (defaults to absolute
 * UTC day of `from` when omitted — prefer the stored rule anchor in production).
 */
export function nextRunFromFrequency(
  frequency: string,
  from: Date,
  anchor?: MonthDayAnchor | null,
): Date {
  const resolved =
    fundingFrequencyUsesMonthDayAnchor(frequency)
      ? (anchor ?? defaultMonthDayAnchorFromDate(from))
      : null

  switch (frequency) {
    case "weekly":
      return addUtcDays(from, 7)
    case "bimonthly":
      return addUtcDays(from, 14)
    case "monthly":
      return addCalendarMonthsUtc(from, 1, resolved!)
    case "every_2mo":
      return addCalendarMonthsUtc(from, 2, resolved!)
    case "every_3mo":
      return addCalendarMonthsUtc(from, 3, resolved!)
    case "every_6mo":
      return addCalendarMonthsUtc(from, 6, resolved!)
    case "annually":
      return addCalendarMonthsUtc(from, 12, resolved!)
    default:
      return addCalendarMonthsUtc(from, 1, resolved ?? defaultMonthDayAnchorFromDate(from))
  }
}
