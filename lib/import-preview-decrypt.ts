import type { ParsedTransaction } from "@/lib/csv"
import { decryptFieldAsymmetric, looksLikeAsymmetricCiphertext } from "@/lib/crypto"
import { ENCRYPTED_DISPLAY } from "@/lib/encrypted-display"

function decryptRowsIndividually(
  rows: ParsedTransaction[],
  secretKey: Uint8Array | null,
): ParsedTransaction[] {
  if (!secretKey) {
    return rows.map((t) => ({
      ...t,
      payee: looksLikeAsymmetricCiphertext(t.payee) ? ENCRYPTED_DISPLAY : t.payee,
      notes:
        t.notes != null && looksLikeAsymmetricCiphertext(t.notes) ? ENCRYPTED_DISPLAY : t.notes,
    }))
  }
  return rows.map((t) => {
    let payee = t.payee
    let notes = t.notes
    try {
      payee = decryptFieldAsymmetric(t.payee, secretKey)
    } catch {
      payee = looksLikeAsymmetricCiphertext(t.payee) ? ENCRYPTED_DISPLAY : t.payee
    }
    if (t.notes) {
      try {
        notes = decryptFieldAsymmetric(t.notes, secretKey)
      } catch {
        notes = looksLikeAsymmetricCiphertext(t.notes) ? ENCRYPTED_DISPLAY : t.notes
      }
    }
    return { ...t, payee, notes }
  })
}

function unsealPendingBatchTransactionBlob(
  sealed: string,
  secretKey: Uint8Array | null,
): ParsedTransaction[] {
  if (!looksLikeAsymmetricCiphertext(sealed)) {
    throw new TypeError("Pending batch transactions are not a sealed ciphertext string")
  }
  if (!secretKey) {
    return [
      {
        date: "",
        payee: ENCRYPTED_DISPLAY,
        amount: 0,
        type: "expense",
        envelopeName: "Uncategorized",
        notes: null,
      },
    ]
  }
  const json = decryptFieldAsymmetric(sealed, secretKey)
  const parsed = JSON.parse(json) as unknown
  if (!Array.isArray(parsed)) {
    throw new TypeError("Sealed pending batch did not contain a transaction array")
  }
  return parsed as ParsedTransaction[]
}

export function isSealedPendingBatchTransactions(value: unknown): value is string {
  return typeof value === "string" && looksLikeAsymmetricCiphertext(value)
}

/** Decrypt statement/email batch rows for importer preview (client-only). */
export function decryptParsedTransactionsForPreview(
  rows: ParsedTransaction[] | string | unknown,
  secretKey: Uint8Array | null,
): ParsedTransaction[] {
  if (isSealedPendingBatchTransactions(rows)) {
    const unsealed = unsealPendingBatchTransactionBlob(rows, secretKey)
    return decryptRowsIndividually(unsealed, secretKey)
  }
  if (!Array.isArray(rows)) {
    throw new TypeError("Pending batch transactions must be an array or sealed ciphertext string")
  }
  return decryptRowsIndividually(rows, secretKey)
}