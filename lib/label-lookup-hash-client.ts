/**
 * Browser WebCrypto HKDF/HMAC for label lookup digests.
 */

import { toBuffer } from "@/lib/crypto"
import { hashPayeeForUser, hashPayeeLegacy } from "@/lib/payee-hash"

export const LOOKUP_HMAC_DOMAIN = "bitbudget:lookup-hmac:v1"

export async function deriveLookupHmacKeyBytesClient(secretKey: Uint8Array): Promise<Uint8Array> {
  const baseKey = await crypto.subtle.importKey("raw", toBuffer(secretKey), "HKDF", false, ["deriveBits"])
  const bits = await crypto.subtle.deriveBits(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: new Uint8Array(),
      info: new TextEncoder().encode(LOOKUP_HMAC_DOMAIN),
    },
    baseKey,
    256,
  )
  return new Uint8Array(bits)
}

async function hmacSha256Hex(message: string, keyBytes: Uint8Array): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    toBuffer(keyBytes),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message.trim()))
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("")
}

export async function hashLabelWithLookupKeyBytesClient(
  plaintext: string,
  lookupKeyBytes: Uint8Array,
): Promise<string> {
  return hmacSha256Hex(plaintext, lookupKeyBytes)
}

export async function primaryLabelLookupDigestClient(
  plaintext: string,
  secretKey: Uint8Array,
): Promise<string> {
  const lookupKeyBytes = await deriveLookupHmacKeyBytesClient(secretKey)
  return hashLabelWithLookupKeyBytesClient(plaintext, lookupKeyBytes)
}

export async function labelLookupDigestVariantsClient(
  plaintext: string,
  secretKey: Uint8Array,
  userPublicKeyHex: string | null,
): Promise<string[]> {
  const trimmed = plaintext.trim()
  const lookupKeyBytes = await deriveLookupHmacKeyBytesClient(secretKey)
  const out = new Set<string>()
  out.add(await hashLabelWithLookupKeyBytesClient(trimmed, lookupKeyBytes))
  if (userPublicKeyHex?.trim()) {
    out.add(hashPayeeForUser(trimmed, userPublicKeyHex.trim()))
  }
  out.add(hashPayeeLegacy(trimmed))
  return [...out]
}