/**
 * Client-encrypted transaction payloads (mirrors RunwayPlan / BtcLoan pattern).
 */

import {
  CLIENT_PAYLOAD_ENCRYPTION_VERSION,
  validateClientEncryptedPayload,
} from "@/lib/client-encrypted-payload"

/** Cleartext fields sealed inside `encryptedPayload` for full_e2ee users. */
export type TransactionSecretPayload = {
  payee: string
  notes: string | null
  amount: number
  /** ISO calendar date YYYY-MM-DD (or full ISO instant string). */
  date: string
  satsAmount?: number | null
  /** Plaid category / merchant metadata — never stored plaintext on disk for full_e2ee. */
  rawInput?: string | null
}

export const TRANSACTION_E2EE_SERVER_DATE_SENTINEL = new Date("1970-01-01T00:00:00.000Z")

export const TRANSACTION_E2EE_PLACEHOLDER_PAYEE = ""

export function isFullE2eeTransactionRow(row: {
  encryptionVersion?: number | null
  encryptedPayload?: string | null
}): boolean {
  return (
    (row.encryptionVersion ?? 0) >= CLIENT_PAYLOAD_ENCRYPTION_VERSION &&
    typeof row.encryptedPayload === "string" &&
    row.encryptedPayload.trim() !== ""
  )
}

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