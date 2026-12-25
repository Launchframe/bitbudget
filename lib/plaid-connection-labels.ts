import { decryptFieldAsymmetric, looksLikeAsymmetricCiphertext } from "@/lib/crypto"

export interface PlaidConnectionAccountSummary {
  accountName: string
  mask: string | null
  type: string
}

function decryptPlaidLabelOrPlain(
  value: string | null | undefined,
  secretKey: Uint8Array | null,
): string | null {
  if (value == null || value.trim() === "") return null
  if (!looksLikeAsymmetricCiphertext(value)) return value.trim()
  if (!secretKey) return null
  try {
    return decryptFieldAsymmetric(value, secretKey).trim() || null
  } catch {
    return null
  }
}

export function decryptPlaidInstitutionTitle(
  institutionName: string | null | undefined,
  secretKey: Uint8Array | null,
): string {
  return (
    decryptPlaidLabelOrPlain(institutionName, secretKey) ??
    formatPlaidInstitutionTitle(null)
  )
}

export function decryptPlaidAccountFields(
  account: PlaidConnectionAccountSummary,
  secretKey: Uint8Array | null,
): PlaidConnectionAccountSummary {
  const accountName = decryptPlaidLabelOrPlain(account.accountName, secretKey) ?? "Account"
  const mask = decryptPlaidLabelOrPlain(account.mask, secretKey)
  return { ...account, accountName, mask }
}

/** User-facing label for a linked account row, e.g. "Checking ••1234". */
export function formatPlaidAccountLabel(account: PlaidConnectionAccountSummary): string {
  const name = account.accountName.trim() || "Account"
  const mask = account.mask?.trim()
  return mask ? `${name} ••${mask}` : name
}

/** Success copy after Link completes. */
export function plaidConnectSuccessMessage(
  institutionName: string,
  accountCount: number,
): string {
  const bank = institutionName.trim() || "bank"
  if (accountCount === 1) {
    return `Your ${bank} account was successfully connected!`
  }
  return `Your ${bank} accounts were successfully connected!`
}

/** Plain-language institution title for connection cards. */
export function formatPlaidInstitutionTitle(institutionName: string | null): string {
  return institutionName?.trim() || "Connected bank"
}
