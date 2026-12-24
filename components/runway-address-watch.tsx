"use client"

import { useEffect, useRef, useState, useSyncExternalStore } from "react"
import { Loader2, RefreshCw, Trash2 } from "lucide-react"
import { useApp } from "@/lib/app-context"
import { SYSTEM_ENVELOPE_ROLE_SAVINGS } from "@/lib/constants"
import { useBtcPrices } from "@/lib/btc-price-context"
import { formatSats } from "@/lib/data"
import {
  addressWatchAmountLabel,
  fetchAddressChainMovements,
  fetchAddressConfirmedSats,
  type AddressChainMovement,
} from "@/lib/esplora-address"
import {
  canMarkChainSendAsSpending,
  chainMovementCalendarDay,
  chainSpendPriceUsd,
  spendAmountUsdFromSend,
} from "@/lib/chain-spend"
import {
  getChainActivityPurposeServerSnapshot,
  getChainActivityPurposeSnapshot,
  setChainActivityPurpose,
  subscribeChainActivityPurpose,
} from "@/lib/chain-activity-purpose-store"
import { todayTransactionCalendarDay } from "@/lib/transaction-dates"
import { useWalletWatches } from "@/lib/use-wallet-watch"
import {
  getWalletWatchSnapshot,
  patchWalletWatch,
  writeWalletWatches,
  type WalletWatch,
  type WatchScriptType,
} from "@/lib/wallet-watch-store"
import { parseWalletWatchInput, sameWatchDescriptor } from "@/lib/wallet-watch-input"
import {
  fetchXpubChainMovements,
  scanXpubWatch,
  XPUB_SCAN_CAP,
} from "@/lib/xpub-watch"
import type { ChainActivityPurpose } from "@/lib/wallet-confirmed-sats"

type AddressRole = "wallet" | "exchange"

/** Add and the automatic reload can overlap. Only the newest request may update the list. */
function bumpActivityGeneration(generations: Record<string, number>, id: string): number {
  const next = (generations[id] ?? 0) + 1
  generations[id] = next
  return next
}

function isLatestActivityGeneration(
  generations: Record<string, number>,
  id: string,
  generation: number,
): boolean {
  return generations[id] === generation
}

async function refreshConfirmedSats(
  watch: WalletWatch,
  onProgress?: (scanned: number) => void,
): Promise<{ confirmedSats: number; scriptType?: WatchScriptType; truncated?: boolean }> {
  if (watch.kind === "xpub") {
    const scan = await scanXpubWatch(watch.descriptor, {
      scriptType: watch.scriptType,
      onProgress,
    })
    return {
      confirmedSats: scan.confirmedSats,
      scriptType: scan.scriptType,
      truncated: scan.truncated,
    }
  }
  return { confirmedSats: await fetchAddressConfirmedSats(watch.descriptor) }
}

async function loadChainMovements(watch: WalletWatch): Promise<AddressChainMovement[]> {
  if (watch.kind === "xpub") {
    return fetchXpubChainMovements(watch.descriptor, { scriptType: watch.scriptType })
  }
  return fetchAddressChainMovements(watch.descriptor)
}

/**
 * Watch individual bitcoin addresses or an account xpub from the browser.
 * Change outputs are not discovered for a single address. No seed field.
 */
export function RunwayAddressWatch() {
  const { currentUserId, addTransaction, discretionaryEnvelopes, activeEnvelopes } = useApp()
  const { currentPrice, getPriceOnDate } = useBtcPrices()
  const watches = useWalletWatches(currentUserId)
  const purposes = useSyncExternalStore(
    subscribeChainActivityPurpose,
    () => getChainActivityPurposeSnapshot(currentUserId),
    getChainActivityPurposeServerSnapshot,
  )
  const [input, setInput] = useState("")
  const [role, setRole] = useState<AddressRole>("wallet")
  const [error, setError] = useState<string | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [markBusyTxid, setMarkBusyTxid] = useState<string | null>(null)
  const [scanProgress, setScanProgress] = useState<Record<string, number>>({})
  const [scanTruncated, setScanTruncated] = useState<Record<string, boolean>>({})
  const [activity, setActivity] = useState<Record<string, AddressChainMovement[]>>({})
  const [activityError, setActivityError] = useState<Record<string, boolean>>({})
  const watchKey = watches.map((watch) => `${watch.id}:${watch.kind}:${watch.descriptor}`).join("|")
  const watchesRef = useRef(watches)
  const busyRef = useRef(false)
  const activityGen = useRef<Record<string, number>>({})
  watchesRef.current = watches

  useEffect(() => {
    const current = watchesRef.current
    if (current.length === 0) return
    let cancelled = false
    for (const watch of current) {
      const generation = bumpActivityGeneration(activityGen.current, watch.id)
      void loadChainMovements(watch)
        .then((rows) => {
          if (cancelled || !isLatestActivityGeneration(activityGen.current, watch.id, generation)) return
          setActivity((prev) => ({ ...prev, [watch.id]: rows }))
          setActivityError((prev) => ({ ...prev, [watch.id]: false }))
        })
        .catch(() => {
          if (cancelled || !isLatestActivityGeneration(activityGen.current, watch.id, generation)) return
          setActivityError((prev) => ({ ...prev, [watch.id]: true }))
        })
    }
    return () => {
      cancelled = true
    }
  }, [watchKey])

  async function refreshOne(watch: WalletWatch) {
    const result = await refreshConfirmedSats(watch, (scanned) => {
      setScanProgress((prev) => ({ ...prev, [watch.id]: scanned }))
    })
    patchWalletWatch(currentUserId, watch.id, {
      confirmedSats: result.confirmedSats,
      updatedAt: new Date().toISOString(),
      ...(result.scriptType ? { scriptType: result.scriptType } : {}),
    })
    setScanTruncated((prev) => ({ ...prev, [watch.id]: result.truncated === true }))
    setScanProgress((prev) => {
      const next = { ...prev }
      delete next[watch.id]
      return next
    })
  }

  async function loadActivity(id: string, watch: WalletWatch) {
    const generation = bumpActivityGeneration(activityGen.current, id)
    try {
      const rows = await loadChainMovements(watch)
      if (!isLatestActivityGeneration(activityGen.current, id, generation)) return
      setActivity((prev) => ({ ...prev, [id]: rows }))
      setActivityError((prev) => ({ ...prev, [id]: false }))
    } catch {
      if (!isLatestActivityGeneration(activityGen.current, id, generation)) return
      setActivityError((prev) => ({ ...prev, [id]: true }))
    }
  }

  async function onAdd() {
    if (busyRef.current || !currentUserId) return
    const parsed = parseWalletWatchInput(input)
    if (!parsed.ok) {
      setError(parsed.error)
      return
    }
    const stored = getWalletWatchSnapshot(currentUserId)
    if (
      stored.some(
        (watch) =>
          watch.kind === parsed.kind &&
          sameWatchDescriptor(parsed.kind, watch.descriptor, parsed.descriptor),
      )
    ) {
      setError(
        parsed.kind === "xpub"
          ? "That account key is already on the list."
          : "That address is already on the list.",
      )
      return
    }
    const next: WalletWatch = {
      id: crypto.randomUUID(),
      label: role === "exchange" ? "Exchange" : parsed.kind === "xpub" ? "Wallet account" : "Wallet",
      role,
      kind: parsed.kind,
      descriptor: parsed.descriptor,
      confirmedSats: 0,
      updatedAt: null,
    }
    writeWalletWatches(currentUserId, [...stored, next])
    setInput("")
    setError(null)
    busyRef.current = true
    setBusyId(next.id)
    try {
      try {
        await refreshOne(next)
      } catch {
        setScanProgress((prev) => {
          const nextProgress = { ...prev }
          delete nextProgress[next.id]
          return nextProgress
        })
        setError(
          parsed.kind === "xpub"
            ? "Couldn't look up that account. Try again."
            : "Couldn't look up that address. Try again.",
        )
        return
      }
      const latest =
        getWalletWatchSnapshot(currentUserId).find((watch) => watch.id === next.id) ?? next
      await loadActivity(next.id, latest)
    } finally {
      busyRef.current = false
      setBusyId(null)
    }
  }

  async function onRefresh(watch: WalletWatch) {
    if (busyRef.current) return
    busyRef.current = true
    setBusyId(watch.id)
    setError(null)
    try {
      try {
        await refreshOne(watch)
      } catch {
        setScanProgress((prev) => {
          const nextProgress = { ...prev }
          delete nextProgress[watch.id]
          return nextProgress
        })
        setError(
          watch.kind === "xpub"
            ? "Couldn't look up that account. Try again."
            : "Couldn't look up that address. Try again.",
        )
        return
      }
      const latest =
        getWalletWatchSnapshot(currentUserId).find((row) => row.id === watch.id) ?? watch
      await loadActivity(watch.id, latest)
    } finally {
      busyRef.current = false
      setBusyId(null)
    }
  }

  function onRemove(id: string) {
    writeWalletWatches(
      currentUserId,
      getWalletWatchSnapshot(currentUserId).filter((watch) => watch.id !== id),
    )
  }

  function priceForSend(row: AddressChainMovement): number | null {
    return chainSpendPriceUsd({
      day: chainMovementCalendarDay(row.time, todayTransactionCalendarDay()),
      currentPriceUsd: currentPrice,
      getPriceOnDate,
    })
  }

  async function onMarkSpending(row: AddressChainMovement) {
    if (!currentUserId || markBusyTxid) return
    const purpose: ChainActivityPurpose = purposes[row.txid]?.purpose ?? "uncategorized"
    const btcPriceUsd = priceForSend(row)
    if (
      !canMarkChainSendAsSpending({
        netSats: row.netSats,
        purpose,
        btcPriceUsd,
      })
    ) {
      return
    }
    const amount = spendAmountUsdFromSend({
      netSats: row.netSats,
      btcPriceUsd,
    })
    if (amount == null) return
    const envelopeId =
      discretionaryEnvelopes[0]?.id ??
      activeEnvelopes.find((envelope) => envelope.systemRole !== SYSTEM_ENVELOPE_ROLE_SAVINGS)?.id ??
      activeEnvelopes[0]?.id
    if (!envelopeId) {
      setError("Add a spending envelope before logging this as spending.")
      return
    }
    setMarkBusyTxid(row.txid)
    setError(null)
    try {
      const ok = await addTransaction({
        date: chainMovementCalendarDay(row.time, todayTransactionCalendarDay()),
        payee: "Bitcoin send",
        amount,
        type: "expense",
        envelopeId,
        tags: [],
        notes: null,
        satsAmount: Math.abs(Math.round(row.netSats)),
        source: "manual",
        excludeFromMainHistory: false,
      })
      if (!ok) {
        setError("Couldn't save that spend. Try again.")
        return
      }
      setChainActivityPurpose(currentUserId, row.txid, { purpose: "spend" })
    } finally {
      setMarkBusyTxid(null)
    }
  }

  return (
    <div className="flex flex-col gap-3 border-t border-[#1F1F1F] pt-3">
      <div className="min-w-0">
        <p className="text-sm font-medium text-foreground">Wallets you watch</p>
        <p className="text-xs text-muted-foreground mt-1">
          Paste a single address or an account xpub. ypub is nested SegWit, zpub is native SegWit
          (bc1q). A bare xpub can be legacy (1…) or SegWit — the scan checks which one this account
          actually used. A single address misses change — wallets send leftover bitcoin to a new
          address. An account key counts receive and change until 20 unused addresses in a row. The
          lookup runs in your browser and asks a public block explorer (mempool.space). BitBudget
          never receives the address or key. The explorer can see your IP address together with what
          you look up. Seeds and private keys are not accepted.
        </p>
      </div>

      {watches.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {watches.map((watch) => (
            <li
              key={watch.id}
              className="flex flex-col gap-2 rounded-xl border border-[#1F1F1F] bg-[#1A1A1A]/40 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <p className="text-sm text-foreground">
                  {watch.role === "exchange"
                    ? "Exchange"
                    : watch.kind === "xpub"
                      ? "Wallet account"
                      : "Wallet"}
                  <span className="text-muted-foreground" aria-live="polite">
                    {" · "}
                    {busyId === watch.id && watch.kind === "xpub" && scanProgress[watch.id]
                      ? `Checking ${scanProgress[watch.id]} addresses…`
                      : addressWatchAmountLabel(watch, busyId === watch.id, formatSats)}
                  </span>
                </p>
                <p className="text-xs text-muted-foreground break-all">{watch.descriptor}</p>
                {scanTruncated[watch.id] ? (
                  <p className="text-xs text-muted-foreground mt-1">
                    Stopped after {XPUB_SCAN_CAP} addresses on a branch. Later addresses were not
                    counted.
                  </p>
                ) : null}
                <AddressActivity
                  rows={activity[watch.id]}
                  failed={activityError[watch.id] === true}
                  purposes={purposes}
                  markBusyTxid={markBusyTxid}
                  canMark={(row) =>
                    canMarkChainSendAsSpending({
                      netSats: row.netSats,
                      purpose: purposes[row.txid]?.purpose ?? "uncategorized",
                      btcPriceUsd: priceForSend(row),
                    })
                  }
                  onMarkSpending={(row) => void onMarkSpending(row)}
                />
              </div>
              <div className="flex shrink-0 gap-2">
                <button
                  type="button"
                  onClick={() => void onRefresh(watch)}
                  disabled={busyId !== null}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#333] px-3 py-2 text-xs text-muted-foreground hover:text-foreground disabled:opacity-50"
                  aria-label={watch.kind === "xpub" ? "Refresh this account" : "Refresh this address"}
                >
                  {busyId === watch.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" aria-hidden />
                  )}
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => onRemove(watch.id)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#333] px-3 py-2 text-xs text-muted-foreground hover:text-red-400"
                  aria-label={watch.kind === "xpub" ? "Remove this account" : "Remove this address"}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="flex flex-col gap-2">
        <div className="flex flex-col gap-2 sm:flex-row">
          <input
            value={input}
            onChange={(event) => setInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                void onAdd()
              }
            }}
            placeholder="Bitcoin address or account xpub"
            autoComplete="off"
            spellCheck={false}
            aria-label="Bitcoin address or account xpub"
            aria-invalid={error != null}
            aria-describedby={error ? "address-watch-error" : undefined}
            className="min-w-0 w-full rounded-lg border border-[#333] bg-[#1A1A1A] px-3 py-2 text-sm text-foreground"
          />
          <button
            type="button"
            onClick={() => void onAdd()}
            disabled={busyId !== null}
            className="w-full shrink-0 rounded-lg bg-[#F7931A] px-4 py-2 text-sm font-semibold text-[#0D0D0D] hover:bg-[#F7931A]/90 disabled:opacity-50 sm:w-auto"
          >
            Add wallet
          </button>
        </div>
        <div className="flex flex-wrap gap-2" role="group" aria-label="What this wallet is">
          <RoleButton current={role} value="wallet" onSelect={setRole} label="Wallet I spend from" />
          <RoleButton current={role} value="exchange" onSelect={setRole} label="Exchange" />
        </div>
        <p className="text-xs text-muted-foreground">
          Choose Exchange if this balance still shows bitcoin you already sent to sell. That amount
          is left out so it is not counted twice.
        </p>
        {error ? (
          <p id="address-watch-error" className="text-xs text-red-400" role="alert">
            {error}
          </p>
        ) : null}
      </div>
    </div>
  )
}

function AddressActivity({
  rows,
  failed,
  purposes,
  markBusyTxid,
  canMark,
  onMarkSpending,
}: {
  rows: AddressChainMovement[] | undefined
  failed: boolean
  purposes: Record<string, { purpose: ChainActivityPurpose }>
  markBusyTxid: string | null
  canMark: (row: AddressChainMovement) => boolean
  onMarkSpending: (row: AddressChainMovement) => void
}) {
  if (failed && (rows == null || rows.length === 0)) {
    return (
      <p className="text-xs text-muted-foreground mt-2">
        Couldn&apos;t load activity for this wallet.
      </p>
    )
  }
  if (rows == null) return null
  const latest = rows.slice(0, 6)
  if (latest.length === 0) {
    return (
      <p className="text-xs text-muted-foreground mt-2">No confirmed activity on this wallet yet.</p>
    )
  }
  return (
    <div className="mt-2 flex flex-col gap-1">
      <p className="text-[11px] text-muted-foreground">
        {failed ? (
          <>Couldn&apos;t load the latest activity. Showing the last update.</>
        ) : (
          "Recent activity. Not spending or income until you say so."
        )}
      </p>
      {failed ? (
        <p className="text-[11px] text-muted-foreground">
          Not spending or income until you say so.
        </p>
      ) : null}
      <ul className="flex flex-col gap-1">
        {latest.map((row) => {
          const purpose = purposes[row.txid]?.purpose ?? "uncategorized"
          const logged = purpose === "spend"
          const showMark = canMark(row)
          return (
            <li key={row.txid} className="text-xs text-foreground break-words">
              <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:justify-between sm:gap-2">
                <span className="min-w-0">
                  {row.netSats > 0 ? "Received" : "Sent"} {formatBitcoin(row.netSats)}
                  {row.time != null ? ` · ${formatChainDay(row.time)}` : ""}
                  {logged ? " · Logged as spending" : ""}
                </span>
                {showMark ? (
                  <button
                    type="button"
                    onClick={() => onMarkSpending(row)}
                    disabled={markBusyTxid !== null}
                    className="shrink-0 self-start rounded-lg border border-[#333] px-2 py-1 text-[11px] text-muted-foreground hover:text-foreground disabled:opacity-50"
                  >
                    {markBusyTxid === row.txid ? "Saving…" : "This was spending"}
                  </button>
                ) : null}
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}

function formatBitcoin(sats: number): string {
  const btc = Math.abs(sats) / 100_000_000
  const text = btc.toFixed(8).replace(/0+$/, "").replace(/\.$/, "")
  return `${text} bitcoin`
}

function formatChainDay(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  })
}

function RoleButton({
  current,
  value,
  label,
  onSelect,
}: {
  current: AddressRole
  value: AddressRole
  label: string
  onSelect: (value: AddressRole) => void
}) {
  const selected = current === value
  return (
    <button
      type="button"
      aria-pressed={selected}
      onClick={() => onSelect(value)}
      className={`rounded-full border px-3 py-1.5 text-xs ${
        selected
          ? "border-[#F7931A] text-[#F7931A]"
          : "border-[#333] text-muted-foreground hover:text-foreground"
      }`}
    >
      {label}
    </button>
  )
}
