/**
 * Shared UTC calendar-month schedule helpers.
 * Fixes Date.UTC day overflow and preserves month-day intent via stored anchors.
 */

export const MONTH_DAY_KIND_DAY_OF_MONTH = "day_of_month" as const
export const MONTH_DAY_KIND_DAYS_BEFORE_MONTH_END = "days_before_month_end" as const

export const MONTH_DAY_KINDS = [
  MONTH_DAY_KIND_DAY_OF_MONTH,
  MONTH_DAY_KIND_DAYS_BEFORE_MONTH_END,
] as const

export type MonthDayKind = (typeof MONTH_DAY_KINDS)[number]

export type MonthDayAnchor =
  | { kind: typeof MONTH_DAY_KIND_DAY_OF_MONTH; day: number }
  | { kind: typeof MONTH_DAY_KIND_DAYS_BEFORE_MONTH_END; n: number }

/** Payday / payDays sentinel for “last day of month” (see lib/payday-cadence.ts). */
export const PAYDAY_LAST_OF_MONTH_SENTINEL = 32

export function lastDayOfMonthUtc(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate()
}

export function resolveMonthDayUtc(
  year: number,
  monthIndex: number,
  anchor: MonthDayAnchor,
): number {
  const last = lastDayOfMonthUtc(year, monthIndex)
  if (anchor.kind === MONTH_DAY_KIND_DAY_OF_MONTH) {
    const day = Math.trunc(anchor.day)
    return Math.min(Math.max(1, day), last)
  }
  const n = Math.max(0, Math.trunc(anchor.n))
  return Math.max(1, last - n)
}

export function defaultMonthDayAnchorFromDate(date: Date): MonthDayAnchor {
  return { kind: MONTH_DAY_KIND_DAY_OF_MONTH, day: date.getUTCDate() }
}

export function monthDayAnchorFromPaydayDay(day: number): MonthDayAnchor {
  if (day === PAYDAY_LAST_OF_MONTH_SENTINEL) {
    return { kind: MONTH_DAY_KIND_DAYS_BEFORE_MONTH_END, n: 0 }
  }
  const d = Math.trunc(day)
  return { kind: MONTH_DAY_KIND_DAY_OF_MONTH, day: Math.min(31, Math.max(1, d)) }
}

export function monthDayAnchorFromFields(
  kind: string | null | undefined,
  value: number | null | undefined,
): MonthDayAnchor | null {
  if (kind === MONTH_DAY_KIND_DAY_OF_MONTH && typeof value === "number" && Number.isFinite(value)) {
    const day = Math.trunc(value)
    if (day >= 1 && day <= 31) return { kind: MONTH_DAY_KIND_DAY_OF_MONTH, day }
    return null
  }
  if (
    kind === MONTH_DAY_KIND_DAYS_BEFORE_MONTH_END &&
    typeof value === "number" &&
    Number.isFinite(value)
  ) {
    const n = Math.trunc(value)
    if (n >= 0 && n <= 30) return { kind: MONTH_DAY_KIND_DAYS_BEFORE_MONTH_END, n }
    return null
  }
  return null
}

/** Parse optional API body fields into an anchor, or null if absent / invalid. */
export function parseMonthDayAnchor(input: {
  monthDayKind?: unknown
  monthDayValue?: unknown
}): MonthDayAnchor | null {
  const { monthDayKind, monthDayValue } = input
  if (monthDayKind === undefined && monthDayValue === undefined) return null
  if (typeof monthDayKind !== "string") return null
  if (typeof monthDayValue !== "number" || !Number.isFinite(monthDayValue)) return null
  return monthDayAnchorFromFields(monthDayKind, monthDayValue)
}

export function monthDayFieldsFromAnchor(anchor: MonthDayAnchor): {
  monthDayKind: MonthDayKind
  monthDayValue: number
} {
  if (anchor.kind === MONTH_DAY_KIND_DAY_OF_MONTH) {
    return { monthDayKind: MONTH_DAY_KIND_DAY_OF_MONTH, monthDayValue: anchor.day }
  }
  return { monthDayKind: MONTH_DAY_KIND_DAYS_BEFORE_MONTH_END, monthDayValue: anchor.n }
}

export function cadenceUsesMonthDayAnchor(cadence: string): boolean {
  return cadence === "monthly" || cadence === "quarterly" || cadence === "annual"
}

export function fundingFrequencyUsesMonthDayAnchor(frequency: string): boolean {
  return (
    frequency === "monthly" ||
    frequency === "every_2mo" ||
    frequency === "every_3mo" ||
    frequency === "every_6mo" ||
    frequency === "annually"
  )
}

/**
 * Advance `from` by `months` calendar months, resolving the day from `anchor`
 * (not from `from`'s day). Preserves UTC clock time; does not mutate `from`.
 */
export function addCalendarMonthsUtc(from: Date, months: number, anchor: MonthDayAnchor): Date {
  const y0 = from.getUTCFullYear()
  const m0 = from.getUTCMonth()
  const targetMonthIndex = m0 + months
  const y = y0 + Math.floor(targetMonthIndex / 12)
  const m = ((targetMonthIndex % 12) + 12) % 12
  const day = resolveMonthDayUtc(y, m, anchor)
  return new Date(
    Date.UTC(
      y,
      m,
      day,
      from.getUTCHours(),
      from.getUTCMinutes(),
      from.getUTCSeconds(),
      from.getUTCMilliseconds(),
    ),
  )
}

export function addUtcDays(from: Date, days: number): Date {
  return new Date(from.getTime() + days * 86_400_000)
}

/** Resolve stored fields, else fall back to absolute day from `from`. */
export function resolveMonthDayAnchor(
  from: Date,
  kind: string | null | undefined,
  value: number | null | undefined,
): MonthDayAnchor {
  return monthDayAnchorFromFields(kind, value) ?? defaultMonthDayAnchorFromDate(from)
}
