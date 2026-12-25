import type { Transaction } from "@/lib/data"

const ONCHAIN_SOURCES = new Set<string>(["onchain_xpub", "onchain_wallet"])

/**
 * Net bitcoin position implied by imported on-chain ledger rows (integer sats).
 * Credits add; expenses subtract. Rows without `satsAmount` are ignored.
 */
export function netOnChainSatsFromLedger(
  transactions: readonly Pick<Transaction, "source" | "type" | "satsAmount">[],
): number {
  let net = 0
  for (const txn of transactions) {
    const src = txn.source ?? "manual"
    if (!ONCHAIN_SOURCES.has(src)) continue
    const sats = txn.satsAmount
    if (typeof sats !== "number" || !Number.isFinite(sats) || sats < 0 || !Number.isInteger(sats)) {
      continue
    }
    if (txn.type === "credit") net += sats
    else if (txn.type === "expense") net -= sats
  }
  return Math.max(0, net)
}