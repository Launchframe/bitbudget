export const RECOVERY_EXPORT_FORMAT_VERSION = 1 as const

export const RECOVERY_EXPORT_CATEGORIES = [
  "transactions",
  "pending_transactions",
  "budgeting",
  "aliases_shortcuts",
  "runway",
  "connected_banks",
] as const

export type RecoveryExportCategory = (typeof RECOVERY_EXPORT_CATEGORIES)[number]

export const RECOVERY_EXPORT_CATEGORY_LABELS: Record<RecoveryExportCategory, string> = {
  transactions: "Transactions",
  pending_transactions: "Pending imports",
  budgeting: "Budgeting (envelopes, tags, recurring, savings)",
  aliases_shortcuts: "Payee aliases & shortcuts",
  runway: "Financial Runway",
  connected_banks: "Connected banks (labels only)",
}

export function isRecoveryExportCategory(value: string): value is RecoveryExportCategory {
  return (RECOVERY_EXPORT_CATEGORIES as readonly string[]).includes(value)
}

export function normalizeRecoveryExportCategories(input: {
  categories?: unknown
  all?: unknown
}): RecoveryExportCategory[] | { error: string } {
  if (input.all === true) {
    return [...RECOVERY_EXPORT_CATEGORIES]
  }
  if (!Array.isArray(input.categories) || input.categories.length === 0) {
    return { error: "Select at least one category or pass all: true" }
  }
  const seen = new Set<string>()
  const out: RecoveryExportCategory[] = []
  for (const raw of input.categories) {
    if (typeof raw !== "string" || !isRecoveryExportCategory(raw)) {
      return { error: `Unknown export category: ${String(raw)}` }
    }
    if (seen.has(raw)) continue
    seen.add(raw)
    out.push(raw)
  }
  return out
}