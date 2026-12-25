import { decryptFieldAsymmetric, looksLikeAsymmetricCiphertext } from "@/lib/crypto"

/**
 * Decrypt a user-entered merchant field (payee, label, alias) stored asymmetrically.
 * Legacy plaintext rows pass through unchanged.
 */
export function decryptMerchantField(
  stored: string,
  secretKey: Uint8Array | null,
): string {
  if (!stored || !secretKey || !looksLikeAsymmetricCiphertext(stored)) {
    return stored
  }
  try {
    return decryptFieldAsymmetric(stored, secretKey)
  } catch {
    return stored
  }
}

export function decryptOptionalMerchantField(
  stored: string | null | undefined,
  secretKey: Uint8Array | null,
): string | null {
  if (stored == null || stored === "") return null
  return decryptMerchantField(stored, secretKey)
}