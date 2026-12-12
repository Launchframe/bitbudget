import { WalletClientError } from "@/lib/wallet/client-http"
import { unwrapDeviceShare, wrapDeviceShare, type DeviceShareEnvelope, type ShareCustodyContext } from "@/lib/wallet/client-custody"
import { openSealedShare, sealShare } from "@/lib/wallet/spend-passphrase"

export interface PasskeyWrap {
  credentialId: string
  prfOutput: Uint8Array
}

/**
 * Seal share A with the spending passphrase, then wrap that seal to both the
 * platform passkey and the backup passkey. The raw share is not left in either envelope.
 */
export async function resealDeviceShares(input: {
  share: Uint8Array
  passphrase: string
  context: ShareCustodyContext
  platform: PasskeyWrap
  backup: PasskeyWrap
}): Promise<{ deviceShare: DeviceShareEnvelope; backupDeviceShare: DeviceShareEnvelope }> {
  const sealed = await sealShare(input.share, input.passphrase, crypto.getRandomValues(new Uint8Array(16)))
  try {
    const deviceShare = await wrapDeviceShare({
      share: sealed, context: input.context, credentialId: input.platform.credentialId,
      prfOutput: input.platform.prfOutput, passphraseSealed: true,
    })
    const backupDeviceShare = await wrapDeviceShare({
      share: sealed, context: input.context, credentialId: input.backup.credentialId,
      prfOutput: input.backup.prfOutput, passphraseSealed: true,
    })
    return { deviceShare, backupDeviceShare }
  } finally {
    sealed.fill(0)
  }
}

/** Unwrap a device envelope and, when it is passphrase-sealed, open that seal. */
export async function openWrappedShare(input: {
  envelope: DeviceShareEnvelope
  credentialId: string
  prfOutput: Uint8Array
  passphrase?: string
}): Promise<Uint8Array> {
  const wrapped = await unwrapDeviceShare({
    envelope: input.envelope, expectedContext: input.envelope.context,
    credentialId: input.credentialId, prfOutput: input.prfOutput,
  })
  if (!input.envelope.passphraseSealed) return wrapped
  if (!input.passphrase) {
    wrapped.fill(0)
    throw new WalletClientError("passphrase-required")
  }
  try {
    return await openSealedShare(wrapped, input.passphrase)
  } catch (error) {
    if (error instanceof Error && error.message === "passphrase-rejected") throw new WalletClientError("passphrase-rejected")
    throw error
  } finally {
    wrapped.fill(0)
  }
}
