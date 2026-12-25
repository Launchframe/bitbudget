/**
 * Per-user payee digests for PayeeEnvelopeMapping (no cross-user dictionary attacks).
 */

import { createHash, createHmac } from "crypto"
import { buildPayeeMatchKeys } from "@/lib/payee-match-keys"

/** Legacy unsalted SHA-256 (pre–privacy hardening); still checked on read. */
export function hashPayeeLegacy(normalizedPayee: string): string {
  return createHash("sha256").update(normalizedPayee).digest("hex")
}

/** HMAC-SHA256 keyed with the user's encryption public key hex (unique per account). */
export function hashPayeeForUser(normalizedPayee: string, userPublicKeyHex: string): string {
  return createHmac("sha256", userPublicKeyHex).update(normalizedPayee).digest("hex")
}

/**
 * All digest variants to try for one payee string (exact + statement variants).
 * Includes legacy SHA-256 and keyed HMAC when `userPublicKeyHex` is set.
 */
export function payeeMatchHashesForUser(
  payee: string,
  userPublicKeyHex: string | null | undefined,
): string[] {
  const { matchKeys } = buildPayeeMatchKeys(payee)
  const out = new Set<string>()
  for (const key of matchKeys) {
    out.add(hashPayeeLegacy(key))
    if (userPublicKeyHex?.trim()) {
      out.add(hashPayeeForUser(key, userPublicKeyHex.trim()))
    }
  }
  return [...out]
}

/** Primary keyed digest for new mapping rows (falls back to legacy when no pubkey). */
export function hashPayeeForMapping(
  normalizedPayee: string,
  userPublicKeyHex: string | null | undefined,
): string {
  if (userPublicKeyHex?.trim()) {
    return hashPayeeForUser(normalizedPayee, userPublicKeyHex.trim())
  }
  return hashPayeeLegacy(normalizedPayee)
}