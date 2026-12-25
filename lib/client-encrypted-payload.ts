/**
 * Client-side asymmetric encryption for JSON record payloads (Runway plan, loans, sales).
 */

import {
  decryptFieldAsymmetric,
  encryptFieldAsymmetric,
  looksLikeAsymmetricCiphertext,
} from "@/lib/crypto"

export const CLIENT_PAYLOAD_ENCRYPTION_VERSION = 1

export function encryptClientPayload(
  payload: unknown,
  recipientPublicKey: Uint8Array,
): string {
  const json = JSON.stringify(payload)
  return encryptFieldAsymmetric(json, recipientPublicKey)
}

export function decryptClientPayload<T>(
  ciphertext: string,
  secretKey: Uint8Array,
): T {
  const json = decryptFieldAsymmetric(ciphertext, secretKey)
  return JSON.parse(json) as T
}

export function validateClientEncryptedPayload(value: unknown): value is string {
  return typeof value === "string" && value.trim() !== "" && looksLikeAsymmetricCiphertext(value)
}

export function bodyUsesClientEncryption(raw: unknown): boolean {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return false
  const obj = raw as Record<string, unknown>
  return (
    obj.encryptionVersion === CLIENT_PAYLOAD_ENCRYPTION_VERSION &&
    validateClientEncryptedPayload(obj.encryptedPayload)
  )
}