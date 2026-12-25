import {
  decryptFieldAsymmetric,
  encryptFieldAsymmetric,
  looksLikeAsymmetricCiphertext,
} from "@/lib/crypto"
import { hashPayeeForUser, hashPayeeLegacy } from "@/lib/payee-hash"

export function isClientEncryptionRequired(user: {
  encryptedPrivacyKey: string | null | undefined
  publicKey?: string | null
}): boolean {
  return Boolean(user.encryptedPrivacyKey?.trim())
}

/** Deterministic per-user digest for envelope/tag/alias uniqueness without server plaintext. */
export function hashStoredLabelKey(
  plaintext: string,
  userPublicKeyHex: string | null | undefined,
): string {
  const key = plaintext.trim()
  if (userPublicKeyHex?.trim()) {
    return hashPayeeForUser(key, userPublicKeyHex.trim())
  }
  return hashPayeeLegacy(key)
}

export function assertClientEncryptedString(
  value: string,
  opts: { userHasEncryption: boolean; field: string },
): void {
  if (!opts.userHasEncryption) return
  if (!looksLikeAsymmetricCiphertext(value)) {
    throw new Error(`${opts.field} must be client-encrypted`)
  }
}

export function sealStringForStorage(plaintext: string, publicKey: Uint8Array): string {
  return encryptFieldAsymmetric(plaintext.trim(), publicKey)
}

export function openSealedString(
  value: string,
  secretKey: Uint8Array | null,
  locked: boolean,
): string {
  if (!secretKey || locked) {
    return looksLikeAsymmetricCiphertext(value) ? "(encrypted)" : value
  }
  if (!looksLikeAsymmetricCiphertext(value)) return value
  try {
    return decryptFieldAsymmetric(value, secretKey)
  } catch {
    return "(encrypted)"
  }
}

export function sealTagsForStorage(tags: string[], publicKey: Uint8Array): string {
  return encryptFieldAsymmetric(JSON.stringify(tags), publicKey)
}

export function parseEncryptedTagsJson(
  stored: string,
  secretKey: Uint8Array | null,
): string[] {
  if (!stored || stored === "[]") return []
  if (!looksLikeAsymmetricCiphertext(stored)) {
    try {
      const parsed = JSON.parse(stored) as unknown
      return Array.isArray(parsed)
        ? parsed.filter((t): t is string => typeof t === "string")
        : []
    } catch {
      return []
    }
  }
  if (!secretKey) return []
  try {
    const plain = decryptFieldAsymmetric(stored, secretKey)
    const parsed = JSON.parse(plain) as unknown
    return Array.isArray(parsed)
      ? parsed.filter((t): t is string => typeof t === "string")
      : []
  } catch {
    return []
  }
}