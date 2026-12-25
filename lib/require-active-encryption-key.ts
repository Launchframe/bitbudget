import { PrivacyKeyLockedError } from "@/lib/privacy-key-locked-error"

export function requireActiveEncryptionKey(opts: {
  accountUsesEncryption: boolean
  publicKey: Uint8Array | null
}): Uint8Array | null {
  if (!opts.accountUsesEncryption) return opts.publicKey
  if (!opts.publicKey) throw new PrivacyKeyLockedError()
  return opts.publicKey
}