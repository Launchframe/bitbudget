import { hexToPublicKey } from "@/lib/crypto"
import { encryptFieldForUser } from "@/lib/server-encrypt"
import {
  assertEncryptionPublicKeyPresent,
  EncryptionPublicKeyRequiredError,
} from "@/lib/transaction-tier-router"

export class InvalidEncryptionPublicKeyError extends Error {
  readonly code = "INVALID_ENCRYPTION_PUBLIC_KEY" as const
  constructor() {
    super("Public encryption key is invalid for sealing Plaid labels")
    this.name = "InvalidEncryptionPublicKeyError"
  }
}

/** Fail-closed before any Plaid DB write when labels will be sealed. */
export function assertPlaidLinkEncryptionPublicKey(
  publicKeyHex: string | null | undefined,
): void {
  assertEncryptionPublicKeyPresent(publicKeyHex)
  const trimmed = publicKeyHex!.trim()
  if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    throw new InvalidEncryptionPublicKeyError()
  }
  try {
    const pk = hexToPublicKey(trimmed)
    if (pk.length !== 32) throw new InvalidEncryptionPublicKeyError()
    const probe = encryptFieldForUser("plaid-link-probe", publicKeyHex)
    if (!probe) throw new EncryptionPublicKeyRequiredError()
  } catch (e) {
    if (
      e instanceof EncryptionPublicKeyRequiredError ||
      e instanceof InvalidEncryptionPublicKeyError
    ) {
      throw e
    }
    throw new InvalidEncryptionPublicKeyError()
  }
}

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