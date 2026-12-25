/**
 * Parse spoken English currency amounts (local only).
 * Supports one–nine hundred ninety-nine and common “fifteen fifty” / dollars-and-cents phrasing.
 */

const SMALL: Record<string, number> = {
  zero: 0,
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
}

const TENS: Record<string, number> = {
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
}

const MAGNITUDE: Record<string, number> = {
  hundred: 100,
  thousand: 1000,
}

export function parseSpokenIntegerPhrase(raw: string): number | null {
  const words = raw
    .toLowerCase()
    .replace(/-/g, " ")
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return null

  let total = 0
  let current = 0

  for (const w of words) {
    if (w in SMALL) {
      current += SMALL[w]!
      continue
    }
    if (w in TENS) {
      current += TENS[w]!
      continue
    }
    if (w === "oh" || w === "o") {
      continue
    }
    if (w in MAGNITUDE) {
      const mag = MAGNITUDE[w]!
      if (current === 0) current = 1
      current *= mag
      if (mag === 1000) {
        total += current
        current = 0
      }
      continue
    }
    return null
  }

  total += current
  if (total <= 0 || total > 999_999) return null
  return total
}

export interface AmountMatch {
  amount: number
  /** Matched substring in the original text (for scrubbing payee). */
  matched: string
  index: number
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100
}

function parseAmountNumber(raw: string): number | null {
  const cleaned = raw.replace(/,/g, "").trim()
  if (!cleaned) return null
  const n = Number(cleaned)
  if (!Number.isFinite(n) || n <= 0) return null
  return roundMoney(n)
}

function looksLikeYear(n: number): boolean {
  return Number.isInteger(n) && n >= 1990 && n <= 2099
}

function looksLikeYearContext(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 8), index).toLowerCase()
  return /\b(?:in|on)\s*$/.test(before)
}

function looksLikeCardContext(text: string, index: number): boolean {
  const before = text.slice(Math.max(0, index - 24), index).toLowerCase()
  return /\bcard\s*$/.test(before) || /\bending\s+in\s*$/.test(before)
}

const SLASH_DATE = /\b\d{1,2}\/\d{1,2}\/\d{2,4}\b/g
const ISO_DATE = /\b20\d{2}-\d{2}-\d{2}\b/g

function dateSpansInText(text: string): Array<{ start: number; end: number }> {
  const spans: Array<{ start: number; end: number }> = []
  for (const re of [SLASH_DATE, ISO_DATE]) {
    re.lastIndex = 0
    for (const m of text.matchAll(re)) {
      if (m.index !== undefined) {
        spans.push({ start: m.index, end: m.index + m[0].length })
      }
    }
  }
  return spans
}

/** True only when the candidate digits are part of a date token, not merely next to one. */
function candidateOverlapsDate(text: string, index: number, raw: string): boolean {
  const candStart = index
  const candEnd = index + raw.length
  for (const { start, end } of dateSpansInText(text)) {
    if (candStart < end && candEnd > start) return true
  }
  return false
}

function looksLikeDateSlash(text: string, matchIndex: number, raw: string): boolean {
  const after = text.slice(matchIndex + raw.length, matchIndex + raw.length + 8)
  if (/^\s*\/\s*\d/.test(after)) return true
  const before = text.slice(Math.max(0, matchIndex - 4), matchIndex)
  if (/\d\s*\/\s*$/.test(before)) return true
  return false
}

function insideIsoDate(text: string, matchIndex: number, raw: string): boolean {
  const start = Math.max(0, matchIndex - 12)
  const end = Math.min(text.length, matchIndex + raw.length + 4)
  const slice = text.slice(start, end)
  const iso = slice.match(/20\d{2}-\d{2}-\d{2}/)
  if (!iso || iso.index === undefined) return false
  const isoStart = start + iso.index
  const isoEnd = isoStart + iso[0].length
  return matchIndex >= isoStart && matchIndex + raw.length <= isoEnd
}

function pushCandidate(
  text: string,
  candidates: AmountMatch[],
  amount: number,
  matched: string,
  index: number,
): void {
  if (amount <= 0) return
  if (looksLikeCardContext(text, index)) return
  if (looksLikeDateSlash(text, index, matched)) return
  if (insideIsoDate(text, index, matched)) return
  if (candidateOverlapsDate(text, index, matched)) return
  if (
    Number.isInteger(amount) &&
    looksLikeYear(amount) &&
    !matched.includes("$") &&
  (looksLikeYearContext(text, index) || insideIsoDate(text, index, matched))
  ) {
    return
  }
  if (
    Number.isInteger(amount) &&
    matched.replace(/,/g, "").length >= 4 &&
    looksLikeCardContext(text, index)
  ) {
    return
  }
  candidates.push({ amount: roundMoney(amount), matched, index })
}

const NUM_WORD =
  "(?:zero|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|hundred|thousand)"
const SPOKEN_AMOUNT_CHUNK = `(?:${NUM_WORD}(?:\\s+${NUM_WORD}){0,4})`

function amountMatchScore(m: AmountMatch): number {
  let score = 0
  if (m.matched.includes("$")) score += 1_000
  if (/\d\.\d{1,2}/.test(m.matched)) score += 500
  if (/\bdollars?\b/i.test(m.matched)) score += 250
  if (/\bcents?\b/i.test(m.matched)) score += 150
  if (/\bbucks?\b/i.test(m.matched)) score += 120
  score += m.matched.length
  if (/^\d{1,2}$/.test(m.matched.trim()) && !m.matched.includes(".")) score -= 200
  return score
}

export function findAmountMatches(text: string): AmountMatch[] {
  const normalized = text.replace(/\u00a0/g, " ")
  const candidates: AmountMatch[] = []

  const dollarNumeric =
    /\$\s*([\d,]+(?:\.\d{1,2})?)/g
  for (const m of normalized.matchAll(dollarNumeric)) {
    const n = parseAmountNumber(m[1]!)
    if (n != null) pushCandidate(normalized, candidates, n, m[0], m.index ?? 0)
  }

  const usdTagged =
    /(?:USD|US\$)\s*([\d,]+(?:\.\d{1,2})?)/gi
  for (const m of normalized.matchAll(usdTagged)) {
    const n = parseAmountNumber(m[1]!)
    if (n != null) pushCandidate(normalized, candidates, n, m[0], m.index ?? 0)
  }

  const verbAmount =
    /\b(?:for|of|charged|spent|purchase(?:d)?|debit(?:ed)?|payment|paid|credited)\s+(?:\$)?\s*([\d,]+(?:\.\d{1,2})?)\b/gi
  for (const m of normalized.matchAll(verbAmount)) {
    const n = parseAmountNumber(m[1]!)
    if (n != null) pushCandidate(normalized, candidates, n, m[0], m.index ?? 0)
  }

  const spokenDollarsCents =
    new RegExp(
      `\\b(${SPOKEN_AMOUNT_CHUNK})\\s+dollars?(?:\\s+and\\s+(${SPOKEN_AMOUNT_CHUNK})\\s+cents?)?\\b`,
      "gi",
    )
  for (const m of normalized.matchAll(spokenDollarsCents)) {
    const whole = parseSpokenIntegerPhrase(m[1]!)
    if (whole == null) continue
    let cents = 0
    if (m[2]) {
      const c = parseSpokenIntegerPhrase(m[2])
      if (c == null || c >= 100) continue
      cents = c
    }
    pushCandidate(normalized, candidates, whole + cents / 100, m[0], m.index ?? 0)
  }

  const numericDollarsCents = /\b(\d{1,4})\s+dollars?\s+(\d{1,2})\s+cents?\b/gi
  for (const m of normalized.matchAll(numericDollarsCents)) {
    const whole = parseAmountNumber(m[1]!)
    const cents = parseAmountNumber(m[2]!)
    if (whole == null || cents == null || cents >= 100) continue
    pushCandidate(normalized, candidates, whole + cents / 100, m[0], m.index ?? 0)
  }

  const decimalDollars =
    /\b(\d{1,4}\.\d{1})\s+dollars?\b/gi
  for (const m of normalized.matchAll(decimalDollars)) {
    const n = parseAmountNumber(m[1]!)
    if (n != null) pushCandidate(normalized, candidates, n, m[0], m.index ?? 0)
  }

  const intDollars =
    /\b(\d{1,4})\s+dollars?\b/gi
  for (const m of normalized.matchAll(intDollars)) {
    const n = parseAmountNumber(m[1]!)
    if (n != null) pushCandidate(normalized, candidates, n, m[0], m.index ?? 0)
  }

  const intBucks = /\b(\d{1,4})\s+bucks?\b/gi
  for (const m of normalized.matchAll(intBucks)) {
    const n = parseAmountNumber(m[1]!)
    if (n != null) pushCandidate(normalized, candidates, n, m[0], m.index ?? 0)
  }

  const fifteenFifty = new RegExp(
    `\\b(${SPOKEN_AMOUNT_CHUNK})\\s+(${NUM_WORD})(?:\\s+(${NUM_WORD}))?\\b`,
    "gi",
  )
  for (const m of normalized.matchAll(fifteenFifty)) {
    if (/\d\.\d{2}/.test(normalized)) continue
    if (/\bdollars?\b/i.test(normalized.slice(m.index ?? 0, (m.index ?? 0) + m[0].length + 12))) {
      continue
    }
    const dollars = parseSpokenIntegerPhrase(m[1]!)
    const centsWords = [m[2], m[3]].filter(Boolean).join(" ")
    let centsPart = parseSpokenIntegerPhrase(centsWords)
    if (dollars == null || centsPart == null) continue
    if (m[2]!.toLowerCase() === "oh" || m[2]!.toLowerCase() === "zero") centsPart = 0
    if (centsPart >= 100) continue
    pushCandidate(normalized, candidates, dollars + centsPart / 100, m[0], m.index ?? 0)
  }

  const bareDecimal = /\b([\d,]+\.\d{1,2})\b/g
  for (const m of normalized.matchAll(bareDecimal)) {
    const n = parseAmountNumber(m[1]!)
    if (n != null) pushCandidate(normalized, candidates, n, m[0], m.index ?? 0)
  }

  const trailingInt = /\b([\d,]{1,7})\s*$/g
  for (const m of normalized.matchAll(trailingInt)) {
    const n = parseAmountNumber(m[1]!)
    if (n != null) pushCandidate(normalized, candidates, n, m[0], m.index ?? 0)
  }

  const midInt =
    /\b([\d,]{1,7})\b(?=\s+(?:dollars?|bucks?|cents?|at|on|from|lunch)\b)/gi
  for (const m of normalized.matchAll(midInt)) {
    const n = parseAmountNumber(m[1]!)
    if (n != null) pushCandidate(normalized, candidates, n, m[0], m.index ?? 0)
  }

  candidates.sort((a, b) => a.index - b.index)
  return candidates
}

export function extractBestAmountMatch(text: string): AmountMatch | null {
  const matches = findAmountMatches(text)
  if (matches.length === 0) return null
  return matches.reduce((best, m) => (amountMatchScore(m) > amountMatchScore(best) ? m : best))
}

export function scrubAmountPhrasesFromText(text: string, amountMatch: AmountMatch | null): string {
  let s = text
  if (amountMatch) {
    s = s.slice(0, amountMatch.index) + " " + s.slice(amountMatch.index + amountMatch.matched.length)
  }
  return s
    .replace(/\$\s*[\d,]+(?:\.\d{1,2})?/g, " ")
    .replace(/\b[\d,]+\.\d{2}\s*(?:USD|dollars?)\b/gi, " ")
    .replace(new RegExp(`\\b${SPOKEN_AMOUNT_CHUNK}\\s+dollars?\\b`, "gi"), " ")
    .replace(/\b\d{1,4}\s+dollars?\s+\d{1,2}\s+cents?\b/gi, " ")
    .replace(/\b\d{1,4}\.\d{1}\s+dollars?\b/gi, " ")
    .replace(/\b\d{1,4}\s+dollars?\b/gi, " ")
    .replace(/\b\d{1,4}\s+bucks?\b/gi, " ")
    .replace(/\b[\d,]+\.\d{1,2}\b/g, " ")
    .replace(/(?<![#\/-])(?<!\d\/)(?<!\d-)\b[\d,]{1,7}\b(?=\s*$)/g, " ")
    .replace(/\s+/g, " ")
    .trim()
}