/**
 * Client-encrypted transaction payloads (mirrors RunwayPlan / BtcLoan pattern).
 */

import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  validateClientEncryptedPayload,
} from "@/lib/client-encrypted-payload"

/** Cleartext fields sealed inside EncryptedTransaction.encryptedPayload. */
export type TransactionSecretPayload = {
  envelopeId: string
  type: string
  tags: string[]
  source: string
  payee: string
  notes: string | null
  amount: number
  date: string
  satsAmount?: number | null
  recurringId?: string | null
  excludeFromMainHistory?: boolean
  fundingBatchId?: string | null
}

export type EncryptedPendingSecretPayload = {
  source: string
  payee: string
  amount: number
  date: string
  notes?: string | null
  suggestedEnvelopeId?: string | null
  confidence: number
  category?: string | null
  plaidTransactionId?: string | null
  tags?: string
}

export function isEncryptedSplitRow(row: {
  encryptionVersion?: number | null
  encryptedPayload?: string | null
}): boolean {
  return (
    (row.encryptionVersion ?? 0) >= CLIENT_PAYLOAD_ENCRYPTION_VERSION &&
    typeof row.encryptedPayload === "string" &&
    row.encryptedPayload.trim() !== ""
  )
}

/** @deprecated use isEncryptedSplitRow */
export const isFullE2eeTransactionRow = isEncryptedSplitRow

export function validateTransactionEncryptedPayload(value: unknown): boolean {
  return validateClientEncryptedPayload(value)
}

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

export function isRandomTransactionId(id: string): boolean {
  return UUID_RE.test(id)
}

export function generateRandomTransactionId(): string {
  return crypto.randomUUID()
}