import { transactionDateFromDb } from "@/lib/transaction-dates"
import { looksLikeAsymmetricCiphertext } from "@/lib/crypto"

export function parseTagsJson(raw: string): string[] {
  try {
    const p = JSON.parse(raw) as unknown
    return Array.isArray(p) && p.every((x) => typeof x === "string") ? p : []
  } catch {
    return []
  }
}

export function jsonTxnRow(t: {
  id: string
  date: Date
  payee: string
  amount: number
  type: string
  envelopeId: string
  tags: string
  notes: string | null
  satsAmount: number | null
  recurringId: string | null
  source: string
  excludeFromMainHistory: boolean
  fundingBatchId: string | null
  fundingBatch?: { periodKey: string; kind: string } | null
  createdAt: Date
  updatedAt: Date
}) {
  return {
    id: t.id,
    date: transactionDateFromDb(t.date),
    payee: t.payee,
    amount: t.amount,
    type: t.type,
    envelopeId: t.envelopeId,
    tags: looksLikeAsymmetricCiphertext(t.tags) ? [] : parseTagsJson(t.tags),
    ...(looksLikeAsymmetricCiphertext(t.tags) ? { tagsCiphertext: t.tags } : {}),
    notes: t.notes ?? null,
    satsAmount: t.satsAmount ?? null,
    recurringId: t.recurringId ?? null,
    source: t.source,
    excludeFromMainHistory: t.excludeFromMainHistory,
    fundingBatchId: t.fundingBatchId,
    fundingBatchPeriodKey: t.fundingBatch?.periodKey ?? null,
    fundingBatchKind: t.fundingBatch?.kind ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }
}

/** Wire shape for EncryptedTransaction rows (client decrypts financial fields). */
export function jsonEncryptedTxnRow(t: {
  id: string
  encryptedPayload: string
  encryptionVersion: number
  createdAt: Date
  updatedAt: Date
}) {
  return {
    id: t.id,
    encryptedPayload: t.encryptedPayload,
    encryptionVersion: t.encryptionVersion,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
  }
}

export function jsonEncryptedPendingRow(t: {
  id: string
  encryptedPayload: string
  encryptionVersion: number
  createdAt: Date
}) {
  return {
    id: t.id,
    encryptedPayload: t.encryptedPayload,
    encryptionVersion: t.encryptionVersion,
    createdAt: t.createdAt.toISOString(),
  }
}