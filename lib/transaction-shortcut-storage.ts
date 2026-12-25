import { looksLikeAsymmetricCiphertext } from "@/lib/crypto"
import { ShortcutSaveError } from "@/lib/payee-alias-errors"
import { decryptMerchantField, decryptOptionalMerchantField } from "@/lib/merchant-field-crypto"

export interface TransactionShortcutApiRow {
  id: string
  payee: string
  defaultAmount: number | null
  envelopeId: string
  label: string | null
  usageCount: number
}

export interface TransactionShortcutDecoded {
  id: string
  payee: string
  defaultAmount: number | null
  envelopeId: string
  label: string | null
  usageCount: number
}

export function decryptTransactionShortcutRow(
  row: TransactionShortcutApiRow,
  secretKey: Uint8Array | null,
): TransactionShortcutDecoded {
  return {
    ...row,
    payee: decryptMerchantField(row.payee, secretKey),
    label: decryptOptionalMerchantField(row.label, secretKey),
  }
}

export async function prepareShortcutSensitiveFields(
  payee: string,
  label: string | null | undefined,
  encrypt: (plaintext: string) => Promise<string>,
): Promise<{ payee: string; label: string | null }> {
  const trimmedPayee = payee.trim()
  if (!trimmedPayee) {
    throw new ShortcutSaveError("empty_payee")
  }
  const payeeStored = await encrypt(trimmedPayee)
  if (!looksLikeAsymmetricCiphertext(payeeStored)) {
    throw new ShortcutSaveError("privacy_key_required")
  }
  let labelStored: string | null = null
  if (label != null && String(label).trim()) {
    labelStored = await encrypt(String(label).trim())
    if (!looksLikeAsymmetricCiphertext(labelStored)) {
      throw new ShortcutSaveError("encryption_failed")
    }
  }
  return { payee: payeeStored, label: labelStored }
}

export function shortcutRowLooksEncrypted(row: {
  payee: string
  label?: string | null
}): boolean {
  if (looksLikeAsymmetricCiphertext(row.payee)) return true
  if (row.label && looksLikeAsymmetricCiphertext(row.label)) return true
  return false
}

export async function fetchDecryptedTransactionShortcuts(
  decryptRow: (row: TransactionShortcutApiRow) => TransactionShortcutDecoded,
): Promise<TransactionShortcutDecoded[]> {
  const res = await fetch("/api/shortcuts")
  if (!res.ok) return []
  const rows = (await res.json()) as TransactionShortcutApiRow[]
  if (!Array.isArray(rows)) return []
  return rows.map(decryptRow)
}