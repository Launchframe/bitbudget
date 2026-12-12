import { walletPasskey } from "@/lib/wallet/browser-passkey"
import { WalletClientError, walletRequest } from "@/lib/wallet/client-http"
import { bytesToHex } from "@/lib/wallet/public-data-tools"
import { normalizeSpendPassphrase, spendPassphraseDigest } from "@/lib/wallet/spend-passphrase"
import type { WalletTestNetwork } from "@/lib/wallet/server/config"

/**
 * Passkey-gated wrap of share B. The passphrase is sent once so the co-signer
 * can seal the share, then dropped. Callers must not persist it.
 */
export async function armSpendPassphrase(input: {
  walletId: string
  network: WalletTestNetwork
  passphrase: string
  currentPassphrase?: string
  signal?: AbortSignal
}): Promise<void> {
  const passphrase = normalizeSpendPassphrase(input.passphrase)
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const digest = await spendPassphraseDigest(passphrase, salt)
  const passkey = await walletPasskey(input.network, true, input.signal, input.walletId, { operation: "arm-passphrase", digest })
  if (!passkey.grantId) throw new WalletClientError("grant-rejected")
  try {
    await walletRequest(`/api/wallets/${input.walletId}/spend-passphrase`, {
      grantId: passkey.grantId,
      passphrase,
      saltHex: bytesToHex(salt),
      ...(input.currentPassphrase ? { currentPassphrase: normalizeSpendPassphrase(input.currentPassphrase) } : {}),
    }, input.signal)
  } finally {
    passkey.prfOutput.fill(0)
  }
}
