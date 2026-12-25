import { transactionDateFromDb } from "@/lib/transaction-dates"
import { isFullE2eeTransactionRow } from "@/lib/transaction-record-crypto"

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
  encryptedPayload?: string | null
  encryptionVersion?: number
}) {
  const e2ee = isFullE2eeTransactionRow(t)
  return {
    id: t.id,
    date: e2ee ? "1970-01-01" : transactionDateFromDb(t.date),
    payee: e2ee ? "" : t.payee,
    amount: e2ee ? 0 : t.amount,
    type: t.type,
    envelopeId: t.envelopeId,
    tags: parseTagsJson(t.tags),
    notes: e2ee ? null : t.notes ?? null,
    satsAmount: e2ee ? null : t.satsAmount ?? null,
    recurringId: t.recurringId ?? null,
    source: t.source,
    excludeFromMainHistory: t.excludeFromMainHistory,
    fundingBatchId: t.fundingBatchId,
    fundingBatchPeriodKey: t.fundingBatch?.periodKey ?? null,
    fundingBatchKind: t.fundingBatch?.kind ?? null,
    createdAt: t.createdAt.toISOString(),
    updatedAt: t.updatedAt.toISOString(),
    ...(e2ee
      ? {
          encryptedPayload: t.encryptedPayload ?? null,
          encryptionVersion: t.encryptionVersion ?? 0,
        }
      : {}),
  }
}