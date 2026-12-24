/** Sources the authenticated client may set on POST /api/transactions (not ledger/cron paths). */
export const CLIENT_POST_TRANSACTION_SOURCES = new Set(["manual", "round_up", "surplus_sweep"])

export function normalizeTransactionSourceForCreate(raw: unknown): string | { error: string } {
  if (raw === undefined || raw === null) return "manual"
  if (typeof raw !== "string") return { error: "source must be a string" }
  const s = raw.trim()
  if (s.length === 0) return "manual"
  if (!/^[a-z0-9_]{1,64}$/.test(s)) return { error: "Invalid source" }
  if (!CLIENT_POST_TRANSACTION_SOURCES.has(s)) return { error: "Invalid source" }
  return s
}

/**
 * Resolve excludeFromMainHistory for POST /api/transactions.
 * Round-up / surplus-sweep legs are always hidden from main history.
 * Manual creates may set true when a skip rule applies (client sends the flag).
 */
export function excludeFromMainHistoryForCreate(
  source: string,
  raw: unknown,
): boolean | { error: string } {
  if (source === "round_up" || source === "surplus_sweep") return true
  if (raw === undefined || raw === null) return false
  if (typeof raw !== "boolean") return { error: "excludeFromMainHistory must be a boolean" }
  return raw
}