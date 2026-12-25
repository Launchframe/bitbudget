"use client"

import { useEffect, useState } from "react"
import { KeyRound } from "lucide-react"
import { openWrappedShare, resealDeviceShares } from "@/lib/wallet/backup-passkey"
import { walletPasskey } from "@/lib/wallet/browser-passkey"
import { unwrapDeviceShare, wrapDeviceShare } from "@/lib/wallet/client-custody"
import { walletClientErrorMessage } from "@/lib/wallet/client-error-message"
import { WalletClientError, walletRequest } from "@/lib/wallet/client-http"
import { openWalletCustodyStore, type StoredWalletCustody } from "@/lib/wallet/wallet-idb"
import type { WorkspaceWallet } from "@/components/wallet/wallet-workspace"

const copy: Record<string, string> = {
  "passphrase-rejected": "That didn't match the spending passphrase on this wallet.",
  "passphrase-required": "Set a spending passphrase on this device before adding a backup passkey.",
  "setup-cancelled": "Approval was cancelled.",
  "passkey-encryption-unavailable": "That passkey did not return the data needed to protect the share.",
  "grant-rejected": "Approval expired. Try again.",
  "credential-rejected": "Use the passkey that protects this wallet on this device.",
  "credential-already-registered": "A backup passkey is already on this account.",
  "registration-required": "Create the wallet passkey before adding a backup.",
  "Verified wallet must not retain a recovery share": "Finish saving the recovery file before changing passkeys.",
  "Wallet revision conflict": "This wallet changed while that was saving. Try again.",
  "passphrase-locked": "Too many wrong spending passphrase attempts.",
  "challenge-rejected": "That approval expired or was already used. Try again.",
  "share-c-rejected": "The co-signer could not verify the wallet share. Try again.",
}

function isTestNetwork(network: WorkspaceWallet["network"]): network is "signet" | "testnet4" | "regtest" {
  return network === "signet" || network === "testnet4" || network === "regtest"
}

function zero(buffers: Uint8Array[]) {
  for (const buffer of buffers) buffer.fill(0)
}

/**
 * Add a second passkey that can unlock share A, or replace the passkey on this device.
 * The new envelope is written locally before the server stores or revokes a credential.
 */
export function BackupPasskeyCard({
  userId, wallet, record, onRecord,
}: {
  userId: string
  wallet: WorkspaceWallet
  record: StoredWalletCustody | null
  onRecord: (record: StoredWalletCustody) => void
}) {
  const [passphrase, setPassphrase] = useState("")
  const [armed, setArmed] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const testNetwork = isTestNetwork(wallet.network)
  const deviceShare = record?.envelopes.deviceShare ?? null

  useEffect(() => {
    if (!testNetwork) return
    let cancelled = false
    void walletRequest(`/api/wallets/${wallet.id}/spend-passphrase`)
      .then((body) => {
        const armedNow = !!body && typeof body === "object" && "armed" in body && body.armed === true
        if (!cancelled) setArmed(armedNow)
      })
      .catch(() => { if (!cancelled) setArmed(null) })
    return () => { cancelled = true }
  }, [testNetwork, wallet.id])

  const fail = (error: unknown) => {
    setMessage({ kind: "error", text: walletClientErrorMessage(error, copy, "Could not update the passkey for this wallet.") })
  }

  const addBackup = async () => {
    setMessage(null)
    if (!testNetwork || !deviceShare || passphrase.trim().length < 8) {
      setMessage({ kind: "error", text: passphrase.trim().length < 8 ? "Enter the spending passphrase for this wallet." : "This device does not hold the wallet share." })
      return
    }
    if (!isTestNetwork(wallet.network)) return
    const network = wallet.network
    setBusy(true)
    const buffers: Uint8Array[] = []
    try {
      await walletRequest(`/api/wallets/${wallet.id}/spend-passphrase`, { check: true, passphrase })
      const platform = await walletPasskey(network, true, undefined, wallet.id)
      buffers.push(platform.prfOutput)
      if (!platform.grantId || platform.credentialId !== deviceShare.credentialId) throw new WalletClientError("credential-rejected")
      const share = await openWrappedShare({
        envelope: deviceShare, credentialId: platform.credentialId, prfOutput: platform.prfOutput, passphrase,
      })
      buffers.push(share)
      const backup = await walletPasskey(network, true, undefined, undefined, undefined, {
        role: "backup",
        attachment: "cross-platform",
        grantId: platform.grantId,
        walletId: wallet.id,
        passphrase,
        beforeVerify: async (credentialId, prfOutput) => {
          const resealed = await resealDeviceShares({
            share, passphrase, context: deviceShare.context,
            platform: { credentialId: platform.credentialId, prfOutput: platform.prfOutput },
            backup: { credentialId, prfOutput },
          })
          const store = await openWalletCustodyStore(userId)
          try {
            const current = await store.getWallet(wallet.id)
            if (!current?.envelopes.deviceShare) throw new WalletClientError("device-share-unavailable")
            const next = await store.replaceEnvelopes(wallet.id, current.revision, {
              ...current.envelopes, deviceShare: resealed.deviceShare, backupDeviceShare: resealed.backupDeviceShare,
            })
            onRecord(next)
          } finally { store.close() }
        },
      })
      buffers.push(backup.prfOutput)
      setPassphrase("")
      setMessage({ kind: "ok", text: "Backup passkey added. Either passkey can unlock this device's share, and sending still asks for the spending passphrase." })
    } catch (error) {
      fail(error)
    } finally {
      zero(buffers)
      setBusy(false)
    }
  }

  const replacePasskey = async () => {
    setMessage(null)
    if (!testNetwork || !deviceShare) {
      setMessage({ kind: "error", text: "This device does not hold the wallet share." })
      return
    }
    if (!isTestNetwork(wallet.network)) return
    const network = wallet.network
    setBusy(true)
    const buffers: Uint8Array[] = []
    try {
      const platform = await walletPasskey(network, true, undefined, wallet.id)
      buffers.push(platform.prfOutput)
      if (!platform.grantId || platform.credentialId !== deviceShare.credentialId) throw new WalletClientError("credential-rejected")
      const wrapped = await unwrapDeviceShare({
        envelope: deviceShare, expectedContext: deviceShare.context, credentialId: platform.credentialId, prfOutput: platform.prfOutput,
      })
      buffers.push(wrapped)
      let pendingId = ""
      await walletPasskey(network, true, undefined, undefined, undefined, {
        replace: true,
        attachment: "platform",
        grantId: platform.grantId,
        walletId: wallet.id,
        beforeVerify: async (credentialId, prfOutput) => {
          const pending = await wrapDeviceShare({
            share: wrapped, context: deviceShare.context, credentialId, prfOutput, passphraseSealed: deviceShare.passphraseSealed === true,
          })
          pendingId = credentialId
          const store = await openWalletCustodyStore(userId)
          try {
            const current = await store.getWallet(wallet.id)
            if (!current?.envelopes.deviceShare) throw new WalletClientError("device-share-unavailable")
            const next = await store.replaceEnvelopes(wallet.id, current.revision, { ...current.envelopes, pendingDeviceShare: pending })
            onRecord(next)
          } finally { store.close() }
        },
      })
      const store = await openWalletCustodyStore(userId)
      try {
        const current = await store.getWallet(wallet.id)
        const pending = current?.envelopes.pendingDeviceShare
        if (!current || !pending || pending.credentialId !== pendingId) throw new WalletClientError("device-share-unavailable")
        const next = await store.replaceEnvelopes(wallet.id, current.revision, {
          ...current.envelopes, deviceShare: pending, pendingDeviceShare: null,
        })
        onRecord(next)
      } finally { store.close() }
      setMessage({ kind: "ok", text: "This device's passkey was replaced. The previous one can no longer approve a send." })
    } catch (error) {
      fail(error)
    } finally {
      zero(buffers)
      setBusy(false)
    }
  }

  return (
    <section className="rounded-2xl border border-border bg-[#0D0D0D] p-4 sm:p-6" aria-label="Backup passkey">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[#F7931A]" aria-hidden />
        <div className="min-w-0">
          <h3 className="font-semibold">Backup passkey</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            Add a second passkey, such as a security key, that can also unlock the share on this device. Sending still needs your spending passphrase. Replacing the passkey on this device writes the new protection before the old one is turned off.
          </p>
        </div>
      </div>
      {testNetwork && deviceShare ? (
        <div className="mt-4 grid gap-3">
          <div className="grid gap-1.5">
            <label htmlFor="backup-passphrase" className="text-sm font-medium">Spending passphrase</label>
            <input id="backup-passphrase" type="password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} autoComplete="current-password" className="h-10 w-full rounded-md border border-[#333] bg-[#1A1A1A] px-3 text-sm" />
          </div>
          {message ? <p role={message.kind === "error" ? "alert" : "status"} className={`text-sm ${message.kind === "error" ? "text-red-300" : "text-green-400"}`}>{message.text}</p> : null}
          <div className="flex flex-col gap-2 sm:flex-row">
            <button type="button" disabled={busy || armed === false || wallet.status !== "ready"} onClick={() => { void addBackup() }} className="inline-flex w-full items-center justify-center rounded-xl bg-[#F7931A] px-4 py-2.5 text-sm font-semibold text-black disabled:opacity-50 sm:w-auto">
              {busy ? "Working…" : "Add a backup passkey"}
            </button>
            <button type="button" disabled={busy || wallet.status !== "ready"} onClick={() => { void replacePasskey() }} className="inline-flex w-full items-center justify-center rounded-xl border border-[#333] px-4 py-2.5 text-sm font-semibold disabled:opacity-50 sm:w-auto">
              Replace the passkey on this device
            </button>
          </div>
          {armed === false ? <p className="text-sm text-muted-foreground">Set a spending passphrase above before adding a backup passkey.</p> : null}
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">
          {deviceShare ? "Sending on this network is not enabled." : "Open this wallet on the device that holds its share to add a backup passkey."}
        </p>
      )}
    </section>
  )
}
