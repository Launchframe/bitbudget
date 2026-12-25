"use client"

import { useEffect, useState } from "react"
import { KeyRound } from "lucide-react"
import { armSpendPassphrase } from "@/lib/wallet/arm-spend-passphrase"
import { walletClientErrorMessage } from "@/lib/wallet/client-error-message"
import { walletRequest } from "@/lib/wallet/client-http"
import type { WorkspaceWallet } from "@/components/wallet/wallet-workspace"

const copy: Record<string, string> = {
  "passphrase-rejected": "That didn't match the spending passphrase already on this wallet.",
  "passphrase-current-required": "Enter your current spending passphrase to change it.",
  "setup-cancelled": "Approval was cancelled.",
  "passkey-encryption-unavailable": "Your passkey did not return the data needed to approve this.",
  "grant-rejected": "Approval expired. Try again.",
  "credential-rejected": "This device's passkey does not match the wallet.",
  "passphrase-locked": "Too many wrong spending passphrase attempts.",
  "challenge-rejected": "That approval expired or was already used. Try again.",
  "share-c-rejected": "The co-signer could not verify the wallet share. Try again.",
}

function isTestNetwork(network: WorkspaceWallet["network"]): network is "signet" | "testnet4" | "regtest" {
  return network === "signet" || network === "testnet4" || network === "regtest"
}

/** Set or change the passphrase the co-signer requires before it will help send. */
export function SpendPassphraseCard({ wallet }: { wallet: WorkspaceWallet }) {
  const [passphrase, setPassphrase] = useState("")
  const [confirm, setConfirm] = useState("")
  const [current, setCurrent] = useState("")
  const [armed, setArmed] = useState<boolean | null>(null)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: "ok" | "error"; text: string } | null>(null)
  const testNetwork = isTestNetwork(wallet.network)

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

  const save = async () => {
    setMessage(null)
    if (!testNetwork) return
    if (passphrase !== confirm) { setMessage({ kind: "error", text: "The two new passphrases don't match." }); return }
    if (passphrase.trim().length < 8) { setMessage({ kind: "error", text: "Use at least 8 characters." }); return }
    if (armed && current.trim().length < 8) { setMessage({ kind: "error", text: "Enter your current spending passphrase to change it." }); return }
    if (!isTestNetwork(wallet.network)) return
    const network = wallet.network
    setBusy(true)
    try {
      await armSpendPassphrase({
        walletId: wallet.id,
        network,
        passphrase,
        currentPassphrase: armed ? current : undefined,
      })
      setPassphrase("")
      setConfirm("")
      setCurrent("")
      setArmed(true)
      setMessage({ kind: "ok", text: "Saved. You'll enter this passphrase each time you send." })
    } catch (error) {
      setMessage({ kind: "error", text: walletClientErrorMessage(error, copy, "Could not save the spending passphrase.") })
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="rounded-2xl border border-border bg-[#0D0D0D] p-4 sm:p-6" onSubmit={(event) => { event.preventDefault(); void save() }} aria-label="Spending passphrase">
      <div className="flex items-start gap-3">
        <KeyRound className="mt-0.5 h-5 w-5 shrink-0 text-[#F7931A]" aria-hidden />
        <div className="min-w-0">
          <h3 className="font-semibold">Spending passphrase</h3>
          <p className="mt-1 text-sm text-muted-foreground">
            {armed
              ? "BitBudget's co-signer asks for this before it will help send. It is not your login and not your recovery password, and it is not kept after you enter it."
              : "Set one before you can send. BitBudget's co-signer asks for it every time and does not keep a copy. It is not your login and not your recovery password."}
          </p>
        </div>
      </div>
      {testNetwork ? (
        <div className="mt-4 grid gap-3">
          {armed ? (
            <div className="grid gap-1.5">
              <label htmlFor="spend-passphrase-current" className="text-sm font-medium">Current passphrase</label>
              <input id="spend-passphrase-current" type="password" value={current} onChange={(event) => setCurrent(event.target.value)} autoComplete="current-password" className="h-10 w-full rounded-md border border-[#333] bg-[#1A1A1A] px-3 text-sm" />
            </div>
          ) : null}
          <div className="grid gap-1.5">
            <label htmlFor="spend-passphrase-new" className="text-sm font-medium">{armed ? "New passphrase" : "Passphrase"}</label>
            <input id="spend-passphrase-new" type="password" value={passphrase} onChange={(event) => setPassphrase(event.target.value)} autoComplete="new-password" className="h-10 w-full rounded-md border border-[#333] bg-[#1A1A1A] px-3 text-sm" />
          </div>
          <div className="grid gap-1.5">
            <label htmlFor="spend-passphrase-confirm" className="text-sm font-medium">Type it again</label>
            <input id="spend-passphrase-confirm" type="password" value={confirm} onChange={(event) => setConfirm(event.target.value)} autoComplete="new-password" className="h-10 w-full rounded-md border border-[#333] bg-[#1A1A1A] px-3 text-sm" />
          </div>
          {message ? <p role={message.kind === "error" ? "alert" : "status"} className={`text-sm ${message.kind === "error" ? "text-red-300" : "text-green-400"}`}>{message.text}</p> : null}
          <button type="submit" disabled={busy || wallet.status !== "ready"} className="inline-flex w-full items-center justify-center rounded-xl bg-[#F7931A] px-4 py-2.5 text-sm font-semibold text-black disabled:opacity-50 sm:w-auto">
            {busy ? "Saving…" : armed ? "Change passphrase" : "Require this passphrase to send"}
          </button>
        </div>
      ) : (
        <p className="mt-4 text-sm text-muted-foreground">Sending on this network is not enabled, so there is no spending passphrase to set.</p>
      )}
    </form>
  )
}
