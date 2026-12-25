import { looksLikeAsymmetricCiphertext } from "@/lib/crypto"
import { formatPlaidAccountLabel } from "@/lib/plaid-connection-labels"

export interface PlaidLinkAccountMetadata {
  name?: string | null
  mask?: string | null
  type?: string | null
}

export interface PlaidLinkSuccessMetadata {
  institution?: { name?: string | null } | null
  accounts?: PlaidLinkAccountMetadata[] | null
}

export interface PlaidConnectSuccessPayload {
  institutionName: string
  accounts: { accountName: string; mask: string | null; type: string }[]
}

/** True when a value must not be shown in post-link UI copy. */
export function looksLikeNonDisplayablePlaidSecret(value: string): boolean {
  const trimmed = value.trim()
  if (!trimmed) return false
  if (trimmed.startsWith("enc:v1:")) return true
  return looksLikeAsymmetricCiphertext(trimmed)
}

export function sanitizePlaidConnectDisplayLabel(
  value: string | null | undefined,
  fallback: string,
): string {
  const trimmed = value?.trim()
  if (!trimmed) return fallback
  if (looksLikeNonDisplayablePlaidSecret(trimmed)) return fallback
  return trimmed
}

/**
 * Build post-link success copy from Plaid Link metadata (plaintext). Never surfaces
 * server-sealed labels from the exchange-token API response.
 */
export function buildPlaidConnectSuccessPayload(
  metadata: PlaidLinkSuccessMetadata,
): PlaidConnectSuccessPayload {
  const institutionName = sanitizePlaidConnectDisplayLabel(
    metadata.institution?.name,
    "Connected institution",
  )

  const accounts = Array.isArray(metadata.accounts)
    ? metadata.accounts.map((account) => ({
        accountName: sanitizePlaidConnectDisplayLabel(account.name, "Connected account"),
        mask: sanitizePlaidConnectDisplayLabel(account.mask, ""),
        type: typeof account.type === "string" && account.type.trim() ? account.type : "other",
      }))
    : []

  return {
    institutionName,
    accounts: accounts.map((a) => ({
      ...a,
      mask: a.mask || null,
    })),
  }
}

export function plaidConnectSuccessHeadline(payload: PlaidConnectSuccessPayload): string {
  const bank = payload.institutionName.trim() || "Connected institution"
  if (payload.accounts.length === 1) {
    return `Your ${bank} account was successfully connected!`
  }
  return `Your ${bank} accounts were successfully connected!`
}

export function plaidConnectSuccessAccountLines(payload: PlaidConnectSuccessPayload): string[] {
  return payload.accounts.map((account) => formatPlaidAccountLabel(account))
}
