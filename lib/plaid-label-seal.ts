import { encryptFieldForUser } from "@/lib/server-encrypt"
import { EncryptionPublicKeyRequiredError } from "@/lib/transaction-tier-router"

/**
 * Seal a Plaid label field to the user's public key. Fail-closed when plaintext is
 * non-empty but no encryption key is configured.
 */
export function sealPlaidLabelForUser(
  plaintext: string | null | undefined,
  publicKeyHex: string | null | undefined,
): string | null {
  const trimmed = plaintext?.trim() ?? ""
  if (!trimmed) return null
  const sealed = encryptFieldForUser(trimmed, publicKeyHex)
  if (!sealed) {
    throw new EncryptionPublicKeyRequiredError()
  }
  return sealed
}