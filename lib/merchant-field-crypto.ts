import { decryptFieldAsymmetric, looksLikeAsymmetricCiphertext } from "@/lib/crypto"
import { ENCRYPTED_DISPLAY } from "@/lib/encrypted-display"

/**
 * Decrypt a user-entered merchant field (payee, label, alias) stored asymmetrically.
 * Legacy plaintext rows pass through when ciphertext is not detected.
 */
export function decryptMerchantField(
  stored: string,
  secretKey: Uint8Array | null,
): string {
  if (!stored) return stored
  const looksEncrypted = looksLikeAsymmetricCiphertext(stored)
  if (!looksEncrypted) return stored
  if (!secretKey) return ENCRYPTED_DISPLAY
  try {
    return decryptFieldAsymmetric(stored, secretKey)
  } catch {
    return ENCRYPTED_DISPLAY
  }
}

export function decryptOptionalMerchantField(
  stored: string | null | undefined,
  secretKey: Uint8Array | null,
): string | null {
  if (stored == null || stored === "") return null
  return decryptMerchantField(stored, secretKey)
}