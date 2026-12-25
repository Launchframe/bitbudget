import { primaryLabelLookupDigestClient } from "@/lib/label-lookup-hash-client"
import { deriveLookupHmacKeyBytes, primaryLabelLookupDigest } from "@/lib/label-lookup-hash"

/** Primary lookup digest for a label using the unlocked secret key (browser). */
export async function clientPrimaryNameHash(
  plaintext: string,
  secretKey: Uint8Array,
  _userPublicKeyHex: string | null,
): Promise<string> {
  void _userPublicKeyHex
  return primaryLabelLookupDigestClient(plaintext, secretKey)
}

/** Sync lookup digest helper for Node tests and server fallbacks with secret bytes. */
export function primaryNameHashWithSecret(
  plaintext: string,
  secretKey: Uint8Array,
  userPublicKeyHex: string | null,
): string {
  const lookupKeyBytes = deriveLookupHmacKeyBytes(secretKey)
  return primaryLabelLookupDigest(plaintext, { lookupKeyBytes, userPublicKeyHex })
}