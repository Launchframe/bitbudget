/**
 * Turn a confirmed chain send into a user-facing expense amount.
 * Chain activity stays out of spend until the user marks it.
 */

import { roundToCents } from "@/lib/decimal-validation"
import { satsToUsd } from "@/lib/runway-ui"
import { chainActivityCountsAsSpending, type ChainActivityPurpose } from "@/lib/wallet-confirmed-sats"

/** Calendar day for a chain movement (UTC), or today when the explorer omitted time. */
export function chainMovementCalendarDay(
  unixSeconds: number | null,
  todayIso: string,
): string {
  if (unixSeconds == null || !Number.isFinite(unixSeconds) || unixSeconds <= 0) {
    return todayIso
  }
  return new Date(unixSeconds * 1000).toISOString().slice(0, 10)
}

/**
 * Price a send on its calendar day. Falls back to spot when history has no
 * usable print for that day.
 */
export function chainSpendPriceUsd(input: {
  day: string
  currentPriceUsd: number | null
  getPriceOnDate?: (date: string) => number
}): number | null {
  const historical = input.getPriceOnDate?.(input.day)
  if (historical != null && Number.isFinite(historical) && historical > 0) {
    return historical
  }
  const spot = input.currentPriceUsd
  if (spot == null || !(spot > 0) || !Number.isFinite(spot)) return null
  return spot
}

/**
 * USD amount for a send row. Requires a price; returns null when the
 * send cannot be priced yet, or when the cent-rounded value is zero.
 */
export function spendAmountUsdFromSend(input: {
  netSats: number
  btcPriceUsd: number | null
}): number | null {
  if (!(input.netSats < 0)) return null
  const price = input.btcPriceUsd
  if (price == null || !(price > 0)) return null
  const usd = satsToUsd(Math.abs(input.netSats), price)
  if (!Number.isFinite(usd) || usd <= 0) return null
  const rounded = roundToCents(usd)
  if (!(rounded > 0)) return null
  return rounded
}

export function canMarkChainSendAsSpending(input: {
  netSats: number
  purpose: ChainActivityPurpose
  btcPriceUsd: number | null
}): boolean {
  if (!(input.netSats < 0)) return false
  if (chainActivityCountsAsSpending(input.purpose)) return false
  if (input.purpose !== "uncategorized") return false
  return spendAmountUsdFromSend(input) != null
}
