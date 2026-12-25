import {
  extractAmountMatchFromText,
  extractPayeeFromText,
  matchEnvelopeNameInText,
} from "@/lib/local-transaction-text-parser"
import { coerceVoiceAmount, resolveVoiceTransactionDate } from "@/lib/voice-relative-dates"

export interface ParsedVoiceTranscript {
  payee: string
  amount: number
  envelopeName: string | null
  envelopeId: string | null
  date: string
}

export function parseVoiceTranscriptLocal(
  transcript: string,
  opts: {
    clientToday: string
    envelopes?: Array<{ id: string; name: string }>
  },
): ParsedVoiceTranscript {
  const trimmed = transcript.trim()
  const amountMatch = extractAmountMatchFromText(trimmed)
  const amount = amountMatch?.amount ?? 0
  const payee =
    extractPayeeFromText(trimmed, amount > 0 ? amount : null, amountMatch) ?? ""

  const envelopeHit = opts.envelopes?.length
    ? matchEnvelopeNameInText(trimmed, opts.envelopes)
    : null

  const date = resolveVoiceTransactionDate({
    transcript: trimmed,
    clientToday: opts.clientToday,
    modelDate: null,
  })

  return {
    payee,
    amount: coerceVoiceAmount(amount),
    envelopeName: envelopeHit?.name ?? null,
    envelopeId: envelopeHit?.id ?? null,
    date,
  }
}