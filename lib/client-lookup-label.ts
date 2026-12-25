import { hashStoredLabelKey } from "@/lib/client-sensitive-field"
import { clientPrimaryNameHash } from "@/lib/client-label-hash"

export async function storedLabelHashForWrite(
  plaintext: string,
  opts: { secretKey: Uint8Array | null; publicKeyHex: string | null },
): Promise<string> {
  if (opts.secretKey) {
    return clientPrimaryNameHash(plaintext, opts.secretKey, opts.publicKeyHex)
  }
  return hashStoredLabelKey(plaintext, opts.publicKeyHex)
}