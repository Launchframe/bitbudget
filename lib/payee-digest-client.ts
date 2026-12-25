/**
 * Browser-compatible payee digests (HMAC-SHA256 + legacy SHA-256) matching {@link payee-hash}.
 */

import { buildPayeeMatchKeys } from "@/lib/payee-match-keys"

function bytesToHex(bytes: Uint8Array): string {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")
}

async function sha256Hex(text: string): Promise<string> {
  const data = new TextEncoder().encode(text)
  const digest = await crypto.subtle.digest("SHA-256", data)
  return bytesToHex(new Uint8Array(digest))
}

async function hmacSha256Hex(message: string, keyMaterialUtf8: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(keyMaterialUtf8),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  )
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(message))
  return bytesToHex(new Uint8Array(sig))
}

export async function hashPayeeForUserClient(
  normalizedPayee: string,
  userPublicKeyHex: string,
): Promise<string> {
  return hmacSha256Hex(normalizedPayee, userPublicKeyHex.trim())
}

export async function hashPayeeLegacyClient(normalizedPayee: string): Promise<string> {
  return sha256Hex(normalizedPayee)
}

export async function payeeMatchHashesForUserClient(
  payee: string,
  userPublicKeyHex: string | null | undefined,
): Promise<string[]> {
  const { matchKeys } = buildPayeeMatchKeys(payee)
  const out = new Set<string>()
  for (const key of matchKeys) {
    out.add(await hashPayeeLegacyClient(key))
    if (userPublicKeyHex?.trim()) {
      out.add(await hashPayeeForUserClient(key, userPublicKeyHex.trim()))
    }
  }
  return [...out]
}

export async function collectPayeeMappingHashesClient(
  payeeStrings: string[],
  userPublicKeyHex: string | null | undefined,
): Promise<string[]> {
  const all = new Set<string>()
  for (const p of payeeStrings) {
    if (!p.trim()) continue
    for (const h of await payeeMatchHashesForUserClient(p, userPublicKeyHex)) {
      all.add(h)
    }
  }
  return [...all]
}