import {
  decryptFieldAsymmetric,
  encryptFieldAsymmetric,
  looksLikeAsymmetricCiphertext,
} from "@/lib/crypto"
import { primaryLabelLookupDigest } from "@/lib/label-lookup-hash"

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
  lookupKeyBytes?: Uint8Array | null,
): string {
  return primaryLabelLookupDigest(plaintext, {
    lookupKeyBytes: lookupKeyBytes ?? undefined,
    userPublicKeyHex,
  })
}

export function applyPlaintextNameToSealedRow<T extends { name: string }>(
  row: T,
  plaintextName: string,
): T {
  return { ...row, name: plaintextName }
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

/** Prefer sealing even an empty tag list when encryption is active (stable ciphertext). */
export function sealTagsForStorageOrEmpty(tags: string[], publicKey: Uint8Array): string {
  return sealTagsForStorage(tags, publicKey)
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