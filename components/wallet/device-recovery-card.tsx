"use client"

import { useEffect, useState } from "react"
import { KeyRound } from "lucide-react"
import { enrollRecoveredDevice, type DeviceRecoveryCore } from "@/lib/wallet/device-recovery"
import { walletClientErrorMessage } from "@/lib/wallet/client-error-message"
import { walletRequest } from "@/lib/wallet/client-http"
import { openWalletCustodyStore, type StoredWalletCustody } from "@/lib/wallet/wallet-idb"
import type { WorkspaceWallet } from "@/components/wallet/wallet-workspace"

const copy: Record<string, string> = {
  "passphrase-rejected": "That didn't match the spending passphrase on this wallet.",
  "passphrase-required": "Enter the spending passphrase for this wallet.",
  "setup-cancelled": "Approval was cancelled.",
  "passkey-encryption-unavailable": "That passkey did not return the data needed to protect the share.",
  "grant-rejected": "This step must not start a new wallet. Try again.",
  "repair-required": "Start recovery again. The previous attempt expired.",
  "repair-in-progress": "A recovery is already in progress. Wait a few minutes, then try again.",
  "group-key-changed": "Recovery stopped because the wallet address would have changed.",
  "wallet-not-found": "That recovery file is for a different wallet.",
  "Unable to decrypt recovery share": "That recovery password did not open the file.",
  "passphrase-locked": "Too many wrong spending passphrase attempts.",
  "challenge-rejected": "That recovery approval expired or was already used. Start again from the beginning.",
  "share-c-rejected": "The co-signer could not verify your recovery file. Re-run the share challenge and try again.",
}

function isTestNetwork(network: WorkspaceWallet["network"]): network is "signet" | "testnet4" | "regtest" {
  return network === "signet" || network === "testnet4" || network === "regtest"
}

/**
 * Enroll this browser from the recovery file. Shown only when share A is not already here.
 * The old device passkey stops working when this one is saved. The wallet address stays the same.
 */
export function DeviceRecoveryCard({
  userId, wallet, record, onRecord,
}: {
  userId: string
  wallet: WorkspaceWallet
  record: StoredWalletCustody | null
  onRecord: (record: StoredWalletCustody) => void
}) {
  const [password, setPassword] = useState("")
  const [passphrase, setPassphrase] = useState("")
  const [fileText, setFileText] = useState("")
  const [armed, setArmed] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [recoveryFile, setRecoveryFile] = useState<string | null>(null)
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const testNetwork = isTestNetwork(wallet.network)
  const hasDeviceShare = Boolean(record?.envelopes.deviceShare)

  useEffect(() => {
    if (!testNetwork || hasDeviceShare) return
    let cancelled = false
    void walletRequest(`/api/wallets/${wallet.id}/spend-passphrase`)
      .then((body) => {
        const armedNow = !!body && typeof body === "object" && "armed" in body && body.armed === true
        if (!cancelled) setArmed(armedNow)
      })
      .catch(() => { if (!cancelled) setArmed(null) })
    return () => { cancelled = true }
  }, [hasDeviceShare, testNetwork, wallet.id])

  if (hasDeviceShare) return null

  const enroll = async () => {
    setMessage(null)
    if (!isTestNetwork(wallet.network)) return
    if (!fileText.trim()) { setMessage({ kind: "error", text: "Choose the recovery file for this wallet." }); return }
    if (password.length < 12) { setMessage({ kind: "error", text: "Enter the recovery password for that file." }); return }
    if (armed && passphrase.trim().length < 8) { setMessage({ kind: "error", text: "Enter the spending passphrase for this wallet." }); return }
    setBusy(true)
    try {
      const core = await import("@/wallet-mpc/pkg/wallet_mpc.js") as unknown as DeviceRecoveryCore
      const result = await enrollRecoveredDevice({
        userId, walletId: wallet.id, fileText, recoveryPassword: password, network: wallet.network,
        ...(armed && passphrase ? { passphrase } : {}),
        core,
      })
      const store = await openWalletCustodyStore(userId)
      try {
        const saved = await store.getWallet(wallet.id)
        if (saved) onRecord(saved)
      } finally { store.close() }
      setRecoveryFile(result.recoveryFile)
      setPassword("")
      setPassphrase("")
      setFileText("")
      setMessage({ kind: "ok", text: "This device can now approve sends. Save the new recovery file. The previous file no longer works." })
    } catch (error) {
      setMessage({ kind: "error", text: walletClientErrorMessage(error, copy, "Recovery could not finish. Your previous recovery file is unchanged.") })
    } finally {
      setBusy(false)
    }
  }

  const download = () => {
    if (!recoveryFile) return
    const url = URL.createObjectURL(new Blob([recoveryFile], { type: "application/json" }))
    const link = document.createElement("a")
    link.href = url
    link.download = "bitbudget-recovery.json"
    link.click()
    URL.revokeObjectURL(url)
  }

  return (
    <section className="min-w-0 rounded-2xl border border-border bg-[#0D0D0D] p-4 sm:p-6">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[#F7931A]" aria-hidden />
        <div className="min-w-0 flex-1 space-y-3">
          <h3 className="font-semibold">Use this wallet on a new device</h3>
          <p className="text-sm text-muted-foreground">Open your recovery file with its password, then approve a new passkey on this device. The wallet address stays the same. The passkey on the old device stops working, and you will download a new recovery file to replace the old one.</p>
          {!testNetwork ? <p className="text-sm text-amber-200">Recovery for this network is not available in this build.</p> : null}
          <label className="block text-sm">
            Recovery file
            <input type="file" accept="application/json,.json" className="mt-1 block w-full text-sm" disabled={!testNetwork || busy} onChange={(event) => {
              const file = event.target.files?.[0]
              if (!file) return
              void file.text().then(setFileText)
            }} />
          </label>
          <label className="block text-sm">
            Recovery password
            <input type="password" autoComplete="current-password" value={password} disabled={!testNetwork || busy} onChange={(event) => setPassword(event.target.value)} className="mt-1 w-full rounded-xl border border-border bg-transparent px-3 py-2" />
          </label>
          {armed ? (
            <label className="block text-sm">
              Spending passphrase
              <input type="password" autoComplete="current-password" value={passphrase} disabled={busy} onChange={(event) => setPassphrase(event.target.value)} className="mt-1 w-full rounded-xl border border-border bg-transparent px-3 py-2" />
            </label>
          ) : null}
          <button type="button" onClick={() => void enroll()} disabled={!testNetwork || busy} className="w-full rounded-xl bg-[#F7931A] px-4 py-2 text-sm font-semibold text-black disabled:opacity-50 sm:w-auto">
            {busy ? "Recovering…" : "Recover on this device"}
          </button>
          {message ? <p className={`text-sm ${message.kind === "ok" ? "text-green-400" : "text-amber-200"}`}>{message.text}</p> : null}
          {recoveryFile ? (
            <button type="button" onClick={download} className="w-full rounded-xl border border-[#F7931A] px-4 py-2 text-sm font-semibold text-[#F7931A] sm:w-auto">
              Download the new recovery file
            </button>
          ) : null}
        </div>
      </div>
    </section>
  )
}
