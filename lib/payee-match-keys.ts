/**
 * Privacy-preserving payee keys for hashed PayeeEnvelopeMapping lookups.
 * Plaintext never goes to Postgres — only hashes of these deterministic keys.
 */

import { collapsePayeeSoftKey, normalizePayeeKey } from "@/lib/payee-canonical"

/** Levenshtein edit distance (for local fuzzy alias / token matching). */
export function levenshteinDistance(a: string, b: string): number {
  if (a === b) return 0
  if (a.length === 0) return b.length
  if (b.length === 0) return a.length

  const rows = a.length + 1
  const cols = b.length + 1
  const dp = new Array<number>(cols)
  for (let j = 0; j < cols; j++) dp[j] = j

  for (let i = 1; i < rows; i++) {
    let prev = i - 1
    dp[0] = i
    for (let j = 1; j < cols; j++) {
      const tmp = dp[j]
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost)
      prev = tmp
    }
  }
  return dp[cols - 1]!
}

const STATEMENT_PREFIX =
  /^(?:sq\s*\*|tst\*|paypal\s*\*|pos\s+|venmo\s*\*|pp\s*\*|chk\s+|dbt\s+|pmt\s+)/i

/** Strip common card-statement prefixes (repeat until stable). */
export function stripStatementPrefixes(payee: string): string {
  let s = payee.trim()
  for (let i = 0; i < 6; i++) {
    const next = s.replace(STATEMENT_PREFIX, "").trim()
    if (next === s) break
    s = next
  }
  return s
}

/** Remove trailing store numbers, auth tails, and marketplace order fragments. */
export function stripStatementNoise(payee: string): string {
  let s = payee.trim()
  s = s.replace(/\s+#\s*\d+.*$/i, "")
  s = s.replace(/\s+\d{3,}$/, "")
  s = s.replace(/\s*\*[a-z0-9].*$/i, "")
  s = s.replace(/\s+mktp\s+us.*$/i, "")
  s = s.replace(/\s+us\s*\d*$/i, "")
  return s.trim()
}

const TOKEN_ABBREV: Record<string, string> = {
  amzn: "amazon",
  amz: "amazon",
  wm: "walmart",
  tgt: "target",
  costco: "costco",
  mcd: "mcdonalds",
  sbux: "starbucks",
  chipotle: "chipotle",
}

/** Expand well-known statement abbreviations on the leading token(s). */
export function expandMerchantAbbreviations(payee: string): string {
  const n = normalizePayeeKey(payee)
  const tokens = n.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return n

  const lead = tokens[0]!
  const expanded = TOKEN_ABBREV[lead]
  if (expanded && expanded !== lead) {
    tokens[0] = expanded
    return tokens.join(" ")
  }
  if (lead === "wm" && tokens[1] === "supercenter") {
    return "walmart supercenter"
  }
  return n
}

export interface CanonicalPayeeVariants {
  /** Normalized display-oriented string */
  primary: string
  /** All hash inputs to try or store */
  matchKeys: string[]
}

function addMatchKey(set: Set<string>, raw: string): void {
  const n = normalizePayeeKey(raw)
  if (n.length >= 2) set.add(n)
  const soft = collapsePayeeSoftKey(raw)
  if (soft.length >= 3) set.add(soft)
}

/**
 * Deterministic variants for one payee string (statement or user label).
 */
export function buildPayeeMatchKeys(payee: string): CanonicalPayeeVariants {
  const keys = new Set<string>()
  const trimmed = payee.trim()
  if (!trimmed) {
    return { primary: "", matchKeys: [] }
  }

  const stages = [
    trimmed,
    stripStatementPrefixes(trimmed),
    stripStatementNoise(stripStatementPrefixes(trimmed)),
    expandMerchantAbbreviations(stripStatementNoise(stripStatementPrefixes(trimmed))),
    expandMerchantAbbreviations(stripStatementPrefixes(trimmed)),
  ]

  for (const stage of stages) {
    addMatchKey(keys, stage)
  }

  const primary =
    expandMerchantAbbreviations(
      stripStatementNoise(stripStatementPrefixes(trimmed)),
    ) || normalizePayeeKey(trimmed)

  return { primary, matchKeys: [...keys] }
}

export const DEFAULT_FUZZY_MAX_DISTANCE = 2

/** Fuzzy match collapsed payee keys (local only). */
export function fuzzyMatchCollapsedKey(
  inputCollapsed: string,
  candidateCollapsed: string,
  maxDistance: number = DEFAULT_FUZZY_MAX_DISTANCE,
): boolean {
  if (inputCollapsed.length < 3 || candidateCollapsed.length < 3) return false
  const maxLen = Math.max(inputCollapsed.length, candidateCollapsed.length)
  const allowed = Math.min(
    maxDistance,
    maxLen <= 5 ? 1 : maxLen <= 8 ? 2 : 3,
  )
  return levenshteinDistance(inputCollapsed, candidateCollapsed) <= allowed
}