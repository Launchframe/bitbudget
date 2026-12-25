/**
 * Deterministic local extraction of payee, amount, and date from bank alerts,
 * SMS bodies, and voice transcripts. No outbound network calls.
 */

import { collapsePayeeSoftKey, normalizePayeeKey } from "@/lib/payee-canonical"
import { expandMerchantAbbreviations, stripStatementNoise, stripStatementPrefixes } from "@/lib/payee-match-keys"

export interface LocalParsedTransaction {
  payee: string
  amount: number
  date: string
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

const AMOUNT_REGEXES: RegExp[] = [
  /\$\s*([\d,]+(?:\.\d{1,2})?)/,
  /(?:USD|US\$)\s*([\d,]+(?:\.\d{1,2})?)/i,
  /\b([\d,]+\.\d{2})\s*(?:USD|dollars?)\b/i,
  /\b(?:for|of|charged|spent|purchase(?:d)?|debit(?:ed)?|payment|paid)\s+(?:\$)?\s*([\d,]+(?:\.\d{1,2})?)\b/i,
  /\b(?:amount|amt)\s*:?\s*\$?\s*([\d,]+(?:\.\d{1,2})?)\b/i,
]

function parseAmountNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim()
  if (!cleaned) return null
  const n = Number(cleaned)
  if (!Number.isFinite(n) || n <= 0) return null
  return Math.round(n * 100) / 100
}

export function extractAmountFromText(text: string): number | null {
  const normalized = text.replace(/\u00a0/g, " ")
  for (const re of AMOUNT_REGEXES) {
    const m = normalized.match(re)
    if (m?.[1]) {
      const n = parseAmountNumber(m[1])
      if (n != null) return n
    }
  }
  return null
}

function pad2(n: number): string {
  return String(n).padStart(2, "0")
}

function isoFromParts(year: number, month: number, day: number): string | null {
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const dt = new Date(year, month - 1, day)
  if (dt.getFullYear() !== year || dt.getMonth() !== month - 1 || dt.getDate() !== day) {
    return null
  }
  return `${year}-${pad2(month)}-${pad2(day)}`
}

export function extractDateFromText(text: string, fallbackIso: string): string {
  const isoMatch = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/)
  if (isoMatch) {
    const iso = isoFromParts(Number(isoMatch[1]), Number(isoMatch[2]), Number(isoMatch[3]))
    if (iso) return iso
  }

  const slashFull = text.match(/\b(\d{1,2})\/(\d{1,2})\/(20\d{2})\b/)
  if (slashFull) {
    const iso = isoFromParts(Number(slashFull[3]), Number(slashFull[1]), Number(slashFull[2]))
    if (iso) return iso
  }

  const slashShort = text.match(/\b(\d{1,2})\/(\d{1,2})\/(?:'|)(\d{2})\b/)
  if (slashShort) {
    const yy = Number(slashShort[3])
    const year = yy >= 70 ? 1900 + yy : 2000 + yy
    const iso = isoFromParts(year, Number(slashShort[1]), Number(slashShort[2]))
    if (iso) return iso
  }

  const onDate = text.match(
    /\bon\s+(\d{1,2})\/(\d{1,2})(?:\/(20\d{2}|\d{2}))?\b/i,
  )
  if (onDate) {
    const yearPart = onDate[3]
    const year = yearPart
      ? yearPart.length === 2
        ? Number(yearPart) >= 70
          ? 1900 + Number(yearPart)
          : 2000 + Number(yearPart)
        : Number(yearPart)
      : new Date(fallbackIso).getFullYear()
    const iso = isoFromParts(year, Number(onDate[1]), Number(onDate[2]))
    if (iso) return iso
  }

  return ISO_DAY.test(fallbackIso) ? fallbackIso : new Date().toISOString().slice(0, 10)
}

const PAYEE_TAIL_STOP =
  /\b(?:on|for|date|ending|card|account|avail|available|balance|ref|auth|pending)\b/i

function cleanPayeeCandidate(raw: string): string {
  let s = raw.trim()
  s = s.replace(/\s+/g, " ")
  s = s.replace(/[|•·]+/g, " ")
  const stop = s.search(PAYEE_TAIL_STOP)
  if (stop > 0) s = s.slice(0, stop).trim()
  s = stripStatementNoise(stripStatementPrefixes(s))
  s = expandMerchantAbbreviations(s)
  return s.trim()
}

const PAYEE_PATTERNS: RegExp[] = [
  /\bat\s+(.+?)(?:\s+on\s+\d|\s+for\s+\$|\s*$|\.)/i,
  /\bfrom\s+(.+?)(?:\s+for\s+|\s+on\s+|\s*$|\.)/i,
  /\bpurchase\s+at\s+(.+?)(?:\s+on\s+|\s*$|\.)/i,
  /\bspent\s+at\s+(.+?)(?:\s+on\s+|\s*$|\.)/i,
  /\bmerchant\s*:?\s*(.+?)(?:\s+amount|\s*$|\.)/i,
  /\bto\s+(.+?)(?:\s+for\s+|\s+on\s+|\s*$|\.)/i,
]

export function extractPayeeFromText(text: string, amount: number | null): string | null {
  const normalized = text.replace(/\u00a0/g, " ").trim()
  if (!normalized) return null

  for (const re of PAYEE_PATTERNS) {
    const m = normalized.match(re)
    if (m?.[1]) {
      const candidate = cleanPayeeCandidate(m[1])
      if (candidate.length >= 2) return candidate
    }
  }

  let scrubbed = normalized
  if (amount != null) {
    const amtStr = String(amount)
    scrubbed = scrubbed.replace(new RegExp(`\\$?\\s*${amtStr.replace(".", "\\.")}`, "g"), " ")
    scrubbed = scrubbed.replace(/\$[\d,]+(?:\.\d{1,2})?/g, " ")
  }
  scrubbed = scrubbed
    .replace(
      /\b(?:debit|credit|purchase|transaction|alert|notification|card|account|payment|charged|spent|withdrawal|deposit)\b/gi,
      " ",
    )
    .replace(/\b(?:today|yesterday|tomorrow|\d+\s+days?\s+ago)\b/gi, " ")
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()

  const words = scrubbed.split(" ").filter((w) => w.length >= 2)
  if (words.length === 0) return null
  const candidate = cleanPayeeCandidate(words.slice(0, 6).join(" "))
  return candidate.length >= 2 ? candidate : null
}

export function parseLocalTransactionText(
  text: string,
  opts?: { fallbackDateIso?: string },
): LocalParsedTransaction | null {
  const trimmed = text.trim().slice(0, 4000)
  if (!trimmed) return null

  const amount = extractAmountFromText(trimmed)
  if (amount == null) return null

  const payee = extractPayeeFromText(trimmed, amount)
  if (!payee) return null

  const fallback =
    opts?.fallbackDateIso && ISO_DAY.test(opts.fallbackDateIso)
      ? opts.fallbackDateIso
      : new Date().toISOString().slice(0, 10)
  const date = extractDateFromText(trimmed, fallback)

  return { payee, amount, date }
}

/** Match envelope name mentions inside free-form text (local fuzzy). */
export function matchEnvelopeNameInText(
  text: string,
  envelopes: Array<{ id: string; name: string }>,
): { id: string; name: string } | null {
  const hay = collapsePayeeSoftKey(text)
  if (hay.length < 2) return null

  const sorted = [...envelopes].sort((a, b) => b.name.length - a.name.length)
  for (const env of sorted) {
    const needle = collapsePayeeSoftKey(env.name)
    if (needle.length < 2) continue
    if (hay.includes(needle)) return env
    const normalizedHay = normalizePayeeKey(text)
    const normalizedName = normalizePayeeKey(env.name)
    if (normalizedHay.includes(normalizedName)) return env
  }
  return null
}