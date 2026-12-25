import { requireActiveEncryptionKey } from "@/lib/require-active-encryption-key"
import { sealStringForStorage } from "@/lib/client-sensitive-field"

/** Fail-closed seal for user-entered labels (aliases, shortcuts, notes, payees). */
export function sealForStorage(
  plaintext: string,
  opts: { accountUsesEncryption: boolean; publicKey: Uint8Array | null },
): string {
  const trimmed = plaintext?.trim() ?? ""
  if (!trimmed) return plaintext
  const pk = requireActiveEncryptionKey(opts)
  if (!pk) return trimmed
  return sealStringForStorage(trimmed, pk)
}