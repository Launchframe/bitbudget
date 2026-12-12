/**
 * Per-custody-wallet budgeting settings: which envelope on-chain spends debit,
 * where receives land, which explorer to query, and the scan gap limit.
 *
 * Stored encrypted with the privacy key in `localStorage` under
 * `bitbudget-wallet-ledger-<userId>` (same wire format as the xpub store:
 * `<iv-hex>:<ciphertext-hex>` of `{ version, wallets: { [walletId]: … } }`).
 * Envelope ids and explorer URLs are budgeting metadata, not key material, but
 * they still describe the user's finances so they never sit in plaintext.
 *
 * The same ciphertext is also saved on the account (`WalletWatchBundle`) so
 * another device can pick up the routing. The server stores it opaquely.
 * `lastSyncAt` stays on this device.
 */

import { decryptField, encryptField } from "@/lib/crypto"
import { walletRequest } from "@/lib/wallet/client-http"
import { packWatchBundle, watchBundleReadSchema } from "@/lib/wallet/watch-bundle"
import { DEFAULT_EXPLORER_URL, DEFAULT_GAP_LIMIT, DEFAULT_RECEIVE_MODE, type WalletReceiveMode } from "@/lib/wallets/xpub-store"
import { normalizeExplorerBaseUrl } from "@/lib/wallets/esplora-client"
import type { BitcoinNetwork } from "@/lib/wallet/types"

export const LEDGER_SETTINGS_VERSION = 1
export const LEDGER_SETTINGS_KEY_PREFIX = "bitbudget-wallet-ledger-"

export interface CustodyLedgerSettings {
  /** Envelope debited by spends (and credited by receives when `receiveMode === "envelope"`). */
  defaultEnvelopeId: string | null
  receiveMode: WalletReceiveMode
  /** Esplora-compatible base URL, no trailing slash. */
  explorerBaseUrl: string
  gapLimit: number
  /** ISO timestamp of the last successful sync on this device. */
  lastSyncAt: string | null
}

interface StoredLedgerEntry {
  revision: number
  pendingPush: boolean
  settings: CustodyLedgerSettings
}

interface LedgerSettingsBlob {
  version: number
  wallets: Record<string, StoredLedgerEntry | CustodyLedgerSettings>
}

export class WatchBundleConflictError extends Error {
  constructor() {
    super("These choices were updated on another device. Review them, then save again.")
    this.name = "WatchBundleConflictError"
  }
}

/**
 * Default explorer per network. mempool.space serves signet/testnet4 under a
 * path prefix; regtest has no public explorer so the user must supply one.
 */
export function defaultExplorerForNetwork(network: BitcoinNetwork): string {
  switch (network) {
    case "mainnet":
      return DEFAULT_EXPLORER_URL
    case "signet":
      return `${DEFAULT_EXPLORER_URL}/signet`
    case "testnet":
      return `${DEFAULT_EXPLORER_URL}/testnet`
    case "testnet4":
      return `${DEFAULT_EXPLORER_URL}/testnet4`
    case "regtest":
      return "http://127.0.0.1:3002"
    default: {
      const exhaustive: never = network
      return exhaustive
    }
  }
}

export function defaultLedgerSettings(network: BitcoinNetwork): CustodyLedgerSettings {
  return {
    defaultEnvelopeId: null,
    receiveMode: DEFAULT_RECEIVE_MODE,
    explorerBaseUrl: defaultExplorerForNetwork(network),
    gapLimit: DEFAULT_GAP_LIMIT,
    lastSyncAt: null,
  }
}

function storageKey(userId: string): string {
  return `${LEDGER_SETTINGS_KEY_PREFIX}${userId}`
}

function readRaw(userId: string): string | null {
  if (typeof window === "undefined") return null
  try {
    return window.localStorage.getItem(storageKey(userId))
  } catch {
    return null
  }
}

function writeRaw(userId: string, value: string): void {
  if (typeof window === "undefined") return
  try {
    window.localStorage.setItem(storageKey(userId), value)
  } catch {
    throw new Error("Failed to save wallet settings (storage may be full or blocked).")
  }
}

function isReceiveMode(value: unknown): value is WalletReceiveMode {
  return value === "savings" || value === "envelope"
}

/** Coerce an untrusted record into a valid settings object, falling back per field. */
export function normalizeLedgerSettings(value: unknown, network: BitcoinNetwork): CustodyLedgerSettings {
  const base = defaultLedgerSettings(network)
  if (!value || typeof value !== "object") return base
  const v = value as Record<string, unknown>
  const gap = typeof v.gapLimit === "number" && Number.isInteger(v.gapLimit) && v.gapLimit >= 1 && v.gapLimit <= 200
    ? v.gapLimit
    : base.gapLimit
  return {
    defaultEnvelopeId: typeof v.defaultEnvelopeId === "string" && v.defaultEnvelopeId ? v.defaultEnvelopeId : null,
    receiveMode: isReceiveMode(v.receiveMode) ? v.receiveMode : base.receiveMode,
    explorerBaseUrl: typeof v.explorerBaseUrl === "string" && v.explorerBaseUrl
      ? normalizeExplorerBaseUrl(v.explorerBaseUrl)
      : base.explorerBaseUrl,
    gapLimit: gap,
    lastSyncAt: typeof v.lastSyncAt === "string" && Number.isFinite(Date.parse(v.lastSyncAt)) ? v.lastSyncAt : null,
  }
}

function isStoredEntry(value: unknown): value is StoredLedgerEntry {
  return !!value && typeof value === "object" && "settings" in value && typeof (value as { revision?: unknown }).revision === "number"
}

function readEntry(value: unknown, network: BitcoinNetwork): StoredLedgerEntry {
  if (isStoredEntry(value)) {
    const revision = Number.isInteger(value.revision) && value.revision >= 0 ? value.revision : 0
    return {
      revision,
      pendingPush: value.pendingPush === true,
      settings: normalizeLedgerSettings(value.settings, network),
    }
  }
  return { revision: 0, pendingPush: false, settings: normalizeLedgerSettings(value, network) }
}

function routingChanged(settings: CustodyLedgerSettings, network: BitcoinNetwork): boolean {
  const defaults = defaultLedgerSettings(network)
  return settings.defaultEnvelopeId !== defaults.defaultEnvelopeId
    || settings.receiveMode !== defaults.receiveMode
    || settings.explorerBaseUrl !== defaults.explorerBaseUrl
    || settings.gapLimit !== defaults.gapLimit
}

async function loadBlob(userId: string, privacyKey: Uint8Array): Promise<LedgerSettingsBlob> {
  const raw = readRaw(userId)
  if (!raw) return { version: LEDGER_SETTINGS_VERSION, wallets: {} }
  const json = await decryptField(raw, privacyKey)
  if (json === raw) throw new Error("Wallet settings are not in encrypted format")
  const parsed = JSON.parse(json) as unknown
  if (!parsed || typeof parsed !== "object" || typeof (parsed as { wallets?: unknown }).wallets !== "object") {
    throw new Error("Wallet settings blob is malformed")
  }
  const obj = parsed as { version?: unknown; wallets: Record<string, unknown> }
  const wallets: LedgerSettingsBlob["wallets"] = {}
  for (const [id, entry] of Object.entries(obj.wallets ?? {})) {
    if (typeof id !== "string" || !id) continue
    wallets[id] = entry as StoredLedgerEntry
  }
  return { version: typeof obj.version === "number" ? obj.version : 0, wallets }
}

async function writeBlob(userId: string, privacyKey: Uint8Array, blob: LedgerSettingsBlob): Promise<void> {
  const json = JSON.stringify({ version: LEDGER_SETTINGS_VERSION, wallets: blob.wallets } satisfies LedgerSettingsBlob)
  writeRaw(userId, await encryptField(json, privacyKey))
}

/** Settings for one custody wallet, or network defaults when none are saved yet. */
export async function loadLedgerSettings(
  userId: string,
  privacyKey: Uint8Array,
  walletId: string,
  network: BitcoinNetwork,
): Promise<CustodyLedgerSettings> {
  const blob = await loadBlob(userId, privacyKey)
  return readEntry(blob.wallets[walletId], network).settings
}

/** Read → merge → encrypt → write. Marks the wallet for the next account sync. */
export async function saveLedgerSettings(
  userId: string,
  privacyKey: Uint8Array,
  walletId: string,
  network: BitcoinNetwork,
  patch: Partial<CustodyLedgerSettings>,
): Promise<CustodyLedgerSettings> {
  const blob = await loadBlob(userId, privacyKey)
  const current = readEntry(blob.wallets[walletId], network)
  const next = normalizeLedgerSettings({ ...current.settings, ...patch }, network)
  blob.wallets[walletId] = { revision: current.revision, pendingPush: true, settings: next }
  await writeBlob(userId, privacyKey, blob)
  return next
}

/**
 * Pull the account copy and push local edits. A newer account copy replaces
 * routing fields and keeps this device's last-sync time. Opening the wallet
 * swallows a failed push; saving surfaces it.
 */
export async function syncLedgerSettings(
  userId: string,
  privacyKey: Uint8Array,
  walletId: string,
  network: BitcoinNetwork,
  intent: "open" | "save",
): Promise<CustodyLedgerSettings> {
  const blob = await loadBlob(userId, privacyKey)
  const local = readEntry(blob.wallets[walletId], network)
  let remote: { revision: number; ciphertext: string | null }
  try {
    remote = watchBundleReadSchema.parse(await walletRequest(`/api/wallets/${walletId}/watch-bundle`))
  } catch {
    if (intent === "save") throw new Error("Could not save these choices to your account. They are saved on this device.")
    return local.settings
  }
  if (remote.revision > local.revision && remote.ciphertext) {
    const json = await decryptField(remote.ciphertext, privacyKey)
    if (json === remote.ciphertext) throw new Error("Wallet settings from your account could not be read.")
    const remoteSettings = normalizeLedgerSettings(JSON.parse(unpackSettings(json)), network)
    const merged = { ...remoteSettings, lastSyncAt: local.settings.lastSyncAt }
    blob.wallets[walletId] = { revision: remote.revision, pendingPush: false, settings: merged }
    await writeBlob(userId, privacyKey, blob)
    if (intent === "save") throw new WatchBundleConflictError()
    return merged
  }
  const shouldPush = local.pendingPush || (remote.revision === 0 && remote.ciphertext === null && local.revision === 0 && routingChanged(local.settings, network))
  if (!shouldPush) return local.settings
  try {
    const ciphertext = await encryptField(packWatchBundle(local.settings), privacyKey)
    const result = watchBundleReadSchema.parse(await walletRequest(`/api/wallets/${walletId}/watch-bundle`, { ciphertext, expectedRevision: remote.revision }))
    if (result.conflict) {
      if (result.ciphertext && result.revision > local.revision) {
        const json = await decryptField(result.ciphertext, privacyKey)
        const remoteSettings = normalizeLedgerSettings(JSON.parse(unpackSettings(json)), network)
        const merged = { ...remoteSettings, lastSyncAt: local.settings.lastSyncAt }
        blob.wallets[walletId] = { revision: result.revision, pendingPush: false, settings: merged }
        await writeBlob(userId, privacyKey, blob)
      }
      if (intent === "save") throw new WatchBundleConflictError()
      return readEntry(blob.wallets[walletId], network).settings
    }
    blob.wallets[walletId] = { revision: result.revision, pendingPush: false, settings: local.settings }
    await writeBlob(userId, privacyKey, blob)
    return local.settings
  } catch (error) {
    if (error instanceof WatchBundleConflictError) throw error
    if (intent === "open") return local.settings
    throw new Error("Could not save these choices to your account. They are saved on this device.")
  }
}

function unpackSettings(json: string): string {
  const parsed: unknown = JSON.parse(json)
  if (!parsed || typeof parsed !== "object" || !("settings" in parsed)) throw new Error("Wallet settings from your account could not be read.")
  return JSON.stringify((parsed as { settings: unknown }).settings)
}

/** Remove one wallet's settings (e.g. after the custody record is deleted on this device). */
export async function clearLedgerSettings(userId: string, privacyKey: Uint8Array, walletId: string): Promise<void> {
  const blob = await loadBlob(userId, privacyKey)
  if (!(walletId in blob.wallets)) return
  delete blob.wallets[walletId]
  await writeBlob(userId, privacyKey, blob)
}
