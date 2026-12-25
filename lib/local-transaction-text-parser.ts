/**
 * Deterministic local extraction of payee, amount, and date from bank alerts,
 * SMS bodies, and voice transcripts. No outbound network calls.
 */

import { collapsePayeeSoftKey, normalizePayeeKey } from "@/lib/payee-canonical"
import { expandMerchantAbbreviations, stripStatementNoise, stripStatementPrefixes } from "@/lib/payee-match-keys"
import {
  extractBestAmountMatch,
  scrubAmountPhrasesFromText,
  type AmountMatch,
} from "@/lib/spoken-amount"

export interface LocalParsedTransaction {
  payee: string
  amount: number
  date: string
}

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/

export function extractAmountFromText(text: string): number | null {
  return extractBestAmountMatch(text)?.amount ?? null
}

export function extractAmountMatchFromText(text: string): AmountMatch | null {
  return extractBestAmountMatch(text)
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
  /\b(?:on|for|date|ending|card|account|avail|available|balance|ref|auth|pending|posted|authorized)\b/i

const INSTITUTION_PREFIX =
  /^(?:chase|wells\s+fargo|bank\s+of\s+america|bofa|capital\s+one|citi|citibank|us\s+bank|pnc|amex|american\s+express)\b/i

function stripPayeeDates(raw: string): string {
  return raw
    .replace(/\b\d{1,2}\/\d{1,2}\/(?:20)?\d{2}\b/g, " ")
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}

function cleanPayeeCandidate(raw: string): string {
  let s = raw.trim()
  s = s.replace(/^\s*(?:at|by|from|to)\s+/i, "")
  s = s.replace(/\b(?:your|account|was)\b/gi, " ")
  s = s.replace(/\s+/g, " ")
  s = s.replace(/[|•·]+/g, " ")
  s = stripPayeeDates(s)
  const stop = s.search(PAYEE_TAIL_STOP)
  if (stop > 0) s = s.slice(0, stop).trim()
  s = s.replace(/\b(?:posted|pending|authorized)\s*$/i, "").trim()
  s = s.replace(/\s+\bon\s*$/i, "").trim()
  s = s.replace(/\b(?:today|yesterday|tomorrow)\b/gi, " ").trim()
  s = stripStatementNoise(stripStatementPrefixes(s))
  s = expandMerchantAbbreviations(s)
  s = s.replace(INSTITUTION_PREFIX, "").trim()
  s = s.replace(/\bcard\s+\d{4}\b/gi, " ").trim()
  s = s.replace(/\b\d{4}\b(?=\s+purchase\b)/gi, " ").trim()
  return s.trim()
}

const PAYEE_TAIL =
  /(?:\s+on\s+(?:\d{1,2}\/|20\d{2}-\d{2}-\d{2})\b|\s+for\s+\$|\s+posted\b|\s+pending\b|\s+authorized\b|\s*$)/i

const PAYEE_PATTERNS: RegExp[] = [
  /\bcredited\s+.*?\s+by\s+(.+)/i,
  /\bfrom\s+(?!your\b)(.+)/i,
  /\bpurchase\s+at\s+(.+)/i,
  /\bspent\s+(?:\$?[\d,.]+\s+)?at\s+(.+)/i,
  /\bat\s+(.+)/i,
  /\bpurchase\s+\$[\d,.]+\s+(.+)/i,
  /\$\s*[\d,.]+\s+(?!by\s)(?!from\s)(?!on\s+(?:\d{1,2}\/|20\d{2}-))(.+)/i,
  /\bmerchant\s*:?\s*(.+)/i,
  /\bto\s+(.+)/i,
]

function trimPayeeCapture(raw: string): string {
  const stop = raw.search(PAYEE_TAIL)
  return (stop > 0 ? raw.slice(0, stop) : raw).trim()
}

export function extractPayeeFromText(
  text: string,
  amount: number | null,
  amountMatch?: AmountMatch | null,
): string | null {
  const normalized = text.replace(/\u00a0/g, " ").trim()
  if (!normalized) return null

  const amountScrubbed = scrubAmountPhrasesFromText(normalized, amountMatch ?? null)

  for (const re of PAYEE_PATTERNS) {
    const m = normalized.match(re)
    if (m?.[1]) {
      const capture = scrubAmountPhrasesFromText(trimPayeeCapture(m[1]), null)
      const candidate = cleanPayeeCandidate(capture)
      if (candidate.length >= 2) return candidate
    }
  }

  let scrubbed = amountScrubbed
  if (amount != null) {
    const amtStr = String(amount)
    scrubbed = scrubbed.replace(new RegExp(`\\$?\\s*${amtStr.replace(".", "\\.")}`, "g"), " ")
    scrubbed = scrubbed.replace(/\$[\d,]+(?:\.\d{1,2})?/g, " ")
  }
  scrubbed = scrubbed
    .replace(
      /\b(?:debit|credit|purchase|transaction|alert|notification|payment|charged|spent|withdrawal|deposit|your|was|credited)\b/gi,
      " ",
    )
    .replace(/\b(?:today|yesterday|tomorrow|\d+\s+days?\s+ago)\b/gi, " ")
    .replace(/\b20\d{2}-\d{2}-\d{2}\b/g, " ")
    .replace(/\b\d{1,2}\/\d{1,2}(?:\/\d{2,4})?\b/g, " ")
    .replace(/\bcard\b/gi, " ")
    .replace(/\b\d{4}\b/g, " ")
    .replace(/\s+/g, " ")
    .trim()

  const words = scrubbed.split(" ").filter((w) => w.length >= 2)
  if (words.length === 0) return null
  const candidate = cleanPayeeCandidate(words.slice(0, 8).join(" "))
  return candidate.length >= 2 ? candidate : null
}

export function parseLocalTransactionText(
  text: string,
  opts?: { fallbackDateIso?: string },
): LocalParsedTransaction | null {
  const trimmed = text.trim().slice(0, 4000)
  if (!trimmed) return null

  const amountMatch = extractBestAmountMatch(trimmed)
  if (!amountMatch) return null

  const payee = extractPayeeFromText(trimmed, amountMatch.amount, amountMatch)
  if (!payee) return null

  const fallback =
    opts?.fallbackDateIso && ISO_DAY.test(opts.fallbackDateIso)
      ? opts.fallbackDateIso
      : new Date().toISOString().slice(0, 10)
  const date = extractDateFromText(trimmed, fallback)

  return { payee, amount: amountMatch.amount, date }
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Whole-word / phrase boundary match for envelope names (no substring false positives). */
export function envelopeNameWordBoundaryRegex(name: string): RegExp {
  const parts = name.trim().split(/\s+/).filter(Boolean).map(escapeRegExp)
  if (parts.length === 0) return /$^/
  return new RegExp(`\\b${parts.join("\\s+")}\\b`, "i")
}

/** Match envelope name mentions inside free-form text (token/word boundaries). */
export function matchEnvelopeNameInText(
  text: string,
  envelopes: Array<{ id: string; name: string }>,
): { id: string; name: string } | null {
  const sorted = [...envelopes].sort((a, b) => b.name.length - a.name.length)
  for (const env of sorted) {
  const trimmedName = env.name.trim()
  if (trimmedName.length < 2) continue
  if (envelopeNameWordBoundaryRegex(trimmedName).test(text)) return env
  const withEnvelopeSuffix = new RegExp(
    `\\b${escapeRegExp(trimmedName)}\\s+envelope\\b`,
    "i",
  )
  if (withEnvelopeSuffix.test(text)) return env
  }
  return null
}

export { collapsePayeeSoftKey, normalizePayeeKey }