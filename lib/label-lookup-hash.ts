/**
 * Per-user label lookup digests (envelope/tag/alias uniqueness) derived from the
 * privacy **secret** key when available. The server stores only the digest —
 * not the HMAC key — so it cannot brute-force names from `nameHash` alone.
 *
 * Server-only paths without the secret use {@link hashStoredLabelKey}'s public-key
 * or legacy SHA-256 fallbacks for migration and backfill.
 */

import { createHmac, hkdfSync } from "node:crypto"
import { hashPayeeForUser, hashPayeeLegacy } from "@/lib/payee-hash"

export const LOOKUP_HMAC_DOMAIN = "bitbudget:lookup-hmac:v1"

export function deriveLookupHmacKeyBytes(secretKey: Uint8Array): Uint8Array {
  return new Uint8Array(
    hkdfSync("sha256", Buffer.from(secretKey), "", LOOKUP_HMAC_DOMAIN, 32),
  )
}

export function hashLabelWithLookupKeyBytes(plaintext: string, lookupKeyBytes: Uint8Array): string {
  const trimmed = plaintext.trim()
  return createHmac("sha256", Buffer.from(lookupKeyBytes)).update(trimmed).digest("hex")
}

/** All digest variants to try when resolving a label (newest first). */
export function labelLookupDigestVariants(
  plaintext: string,
  opts: {
    lookupKeyBytes?: Uint8Array | null
    userPublicKeyHex?: string | null
  },
): string[] {
  const trimmed = plaintext.trim()
  const out = new Set<string>()
  if (opts.lookupKeyBytes) {
    out.add(hashLabelWithLookupKeyBytes(trimmed, opts.lookupKeyBytes))
  }
  if (opts.userPublicKeyHex?.trim()) {
    out.add(hashPayeeForUser(trimmed, opts.userPublicKeyHex.trim()))
  }
  out.add(hashPayeeLegacy(trimmed))
  return [...out]
}

export function primaryLabelLookupDigest(
  plaintext: string,
  opts: {
    lookupKeyBytes?: Uint8Array | null
    userPublicKeyHex?: string | null
  },
): string {
  const variants = labelLookupDigestVariants(plaintext, opts)
  return variants[0]!
}