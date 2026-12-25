/**
 * Browser-only map of chain txid → purpose for Runway address activity.
 * Marking a send as spending posts a normal expense; this store remembers so
 * the same send is not posted twice. Cleared on logout with wallet watches.
 */

import { isValidBitcoinTxid } from "@/lib/esplora-address"
import type { ChainActivityPurpose } from "@/lib/wallet-confirmed-sats"

export const CHAIN_ACTIVITY_PURPOSE_STORAGE_KEY = "bitbudget-chain-activity-purpose"

export function chainActivityPurposeStorageKey(userId: string): string {
  return `${CHAIN_ACTIVITY_PURPOSE_STORAGE_KEY}:${userId}`
}

export interface ChainActivityPurposeEntry {
  purpose: ChainActivityPurpose
  /** Client transaction id after a successful "This was spending" post. */
  transactionId?: string
}

type PurposeMap = Record<string, ChainActivityPurposeEntry>

type Listener = () => void

const listeners = new Set<Listener>()
const EMPTY: PurposeMap = Object.freeze({})
let cachedKey: string | null = null
let cachedRaw: string | null | undefined
let cachedMap: PurposeMap = EMPTY
/** Incremented on logout clears so late in-flight writes are ignored. */
let purposeWriteGeneration = 0

export interface ChainActivityPurposeWriteGuard {
  writeGeneration: number
}

export function getChainActivityPurposeWriteGeneration(): number {
  return purposeWriteGeneration
}

export function beginChainActivityPurposeWrite(): ChainActivityPurposeWriteGuard {
  return { writeGeneration: purposeWriteGeneration }
}

export function subscribeChainActivityPurpose(listener: Listener): () => void {
  const wasEmpty = listeners.size === 0
  listeners.add(listener)
  if (wasEmpty && typeof window !== "undefined") {
    window.addEventListener("storage", onStorage)
  }
  return () => {
    listeners.delete(listener)
    if (listeners.size === 0 && typeof window !== "undefined") {
      window.removeEventListener("storage", onStorage)
    }
  }
}

export function getChainActivityPurposeSnapshot(userId: string | null): PurposeMap {
  if (!userId || typeof window === "undefined") return EMPTY
  const key = chainActivityPurposeStorageKey(userId)
  let raw: string | null = null
  try {
    raw = window.localStorage.getItem(key)
  } catch {
    return cachedKey === key ? cachedMap : EMPTY
  }
  if (key === cachedKey && raw === cachedRaw) return cachedMap
  cachedKey = key
  cachedRaw = raw
  cachedMap = parsePurposeMap(raw)
  return cachedMap
}

export function getChainActivityPurposeServerSnapshot(): PurposeMap {
  return EMPTY
}

export function purposeForTxid(
  userId: string | null,
  txid: string,
): ChainActivityPurpose {
  const entry = getChainActivityPurposeSnapshot(userId)[txid]
  return entry?.purpose ?? "uncategorized"
}

export function setChainActivityPurpose(
  userId: string | null,
  txid: string,
  entry: ChainActivityPurposeEntry,
  guard?: ChainActivityPurposeWriteGuard,
): void {
  if (guard != null && guard.writeGeneration !== purposeWriteGeneration) return
  const normalized = txid.trim()
  if (!userId || !isValidBitcoinTxid(normalized)) return
  if (!isPurpose(entry.purpose)) return
  const next: PurposeMap = {
    ...getChainActivityPurposeSnapshot(userId),
    [normalized]: {
      purpose: entry.purpose,
      ...(typeof entry.transactionId === "string" && entry.transactionId
        ? { transactionId: entry.transactionId }
        : {}),
    },
  }
  writePurposeMap(userId, next)
}

/** Complete a spend mark after `addTransaction`; honors logout generation guards. */
export function completeChainActivityPurposeWrite(
  userId: string | null,
  txid: string,
  entry: ChainActivityPurposeEntry,
  guard: ChainActivityPurposeWriteGuard,
): void {
  setChainActivityPurpose(userId, txid, entry, guard)
}

/** Logout: drop every account's purpose map from this browser. */
export function clearAllChainActivityPurposes(): void {
  purposeWriteGeneration++
  cachedKey = null
  cachedRaw = undefined
  cachedMap = EMPTY
  try {
    if (typeof window !== "undefined") {
      const keys: string[] = []
      for (let i = 0; i < window.localStorage.length; i++) {
        const key = window.localStorage.key(i)
        if (
          key === CHAIN_ACTIVITY_PURPOSE_STORAGE_KEY ||
          key?.startsWith(`${CHAIN_ACTIVITY_PURPOSE_STORAGE_KEY}:`)
        ) {
          keys.push(key)
        }
      }
      for (const key of keys) window.localStorage.removeItem(key)
    }
  } catch {
    /* ignore */
  }
  emit()
}

function writePurposeMap(userId: string, map: PurposeMap): void {
  const raw = JSON.stringify({ version: 1, purposes: map })
  const key = chainActivityPurposeStorageKey(userId)
  cachedKey = key
  cachedRaw = raw
  cachedMap = map
  try {
    if (typeof window !== "undefined") {
      window.localStorage.setItem(key, raw)
    }
  } catch {
    /* private mode — keep in-memory */
  }
  emit()
}

function parsePurposeMap(raw: string | null): PurposeMap {
  if (!raw) return EMPTY
  let parsed: unknown
  try {
    parsed = JSON.parse(raw)
  } catch {
    return EMPTY
  }
  if (!parsed || typeof parsed !== "object") return EMPTY
  const purposes = (parsed as { purposes?: unknown }).purposes
  if (!purposes || typeof purposes !== "object") return EMPTY
  const out: PurposeMap = {}
  for (const [txid, value] of Object.entries(purposes as Record<string, unknown>)) {
    if (!txid || typeof txid !== "string" || !isValidBitcoinTxid(txid)) continue
    if (!value || typeof value !== "object") continue
    const purpose = (value as { purpose?: unknown }).purpose
    if (!isPurpose(purpose)) continue
    const transactionId = (value as { transactionId?: unknown }).transactionId
    out[txid] = {
      purpose,
      ...(typeof transactionId === "string" && transactionId
        ? { transactionId }
        : {}),
    }
  }
  return Object.keys(out).length === 0 ? EMPTY : out
}

function isPurpose(value: unknown): value is ChainActivityPurpose {
  return (
    value === "uncategorized" ||
    value === "spend" ||
    value === "collateral_post" ||
    value === "collateral_return" ||
    value === "sent_to_sell"
  )
}

function onStorage(event: StorageEvent) {
  if (
    event.key !== CHAIN_ACTIVITY_PURPOSE_STORAGE_KEY &&
    !event.key?.startsWith(`${CHAIN_ACTIVITY_PURPOSE_STORAGE_KEY}:`)
  ) {
    return
  }
  cachedKey = null
  cachedRaw = undefined
  emit()
}

function emit() {
  for (const listener of listeners) listener()
}
