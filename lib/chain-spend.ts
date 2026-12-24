/**
 * Turn a confirmed chain send into a user-facing expense amount.
 * Chain activity stays out of spend until the user marks it.
 */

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
 * USD amount for a send row. Requires a spot price; returns null when the
 * send cannot be priced yet (button should stay off).
 */
export function spendAmountUsdFromSend(input: {
  netSats: number
  btcPriceUsd: number | null
}): number | null {
  if (!(input.netSats < 0)) return null
  const price = input.btcPriceUsd
  if (price == null || !(price > 0)) return null
  const usd = satsToUsd(Math.abs(input.netSats), price)
  if (!Number.isFinite(usd)) return null
  const rounded = Math.round(usd * 100) / 100
  if (rounded <= 0) return null
  return rounded
}

/** Historical daily price when available, otherwise spot. */
export function chainSendBtcPriceUsd(input: {
  unixSeconds: number | null
  todayIso: string
  getPriceOnDate: (date: string) => number
  spotBtcPriceUsd: number | null
}): number | null {
  const day = chainMovementCalendarDay(input.unixSeconds, input.todayIso)
  const historical = input.getPriceOnDate(day)
  if (Number.isFinite(historical) && historical > 0) return historical
  const spot = input.spotBtcPriceUsd
  if (spot != null && spot > 0) return spot
  return null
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
