/**
 * Browser-only account xpub → receive/change addresses for Runway watches.
 * Seeds and private keys stay rejected. Lookups still go to Esplora from the
 * browser; BitBudget never receives the descriptor.
 */

import { HDKey } from "@scure/bip32"
import { base58check } from "@scure/base"
import { sha256 } from "@noble/hashes/sha2.js"
import { NETWORK, p2pkh, p2sh, p2wpkh } from "@scure/btc-signer"
import {
  fetchAddressChainMovements,
  fetchAddressWatchStats,
  type AddressChainMovement,
  type EsploraFetchInit,
} from "@/lib/esplora-address"

const b58check = base58check(sha256)

/** Electrum-style gap: stop after this many unused addresses in a row. */
export const XPUB_GAP_LIMIT = 20
/** Hard stop per branch so a deep wallet cannot hang the browser. */
export const XPUB_SCAN_CAP = 200
/** @deprecated Use XPUB_GAP_LIMIT. Kept so older tests still name the window. */
export const XPUB_SCAN_LIMIT = XPUB_GAP_LIMIT

const XPUB_VERSION = new Uint8Array([0x04, 0x88, 0xb2, 0x1e])

export type XpubScriptType = "p2wpkh" | "p2sh-p2wpkh" | "p2pkh"

export interface ParsedAccountXpub {
  /** Normalized descriptor stored on the watch (original trimmed string). */
  descriptor: string
  scriptType: XpubScriptType
  /** Bare xpub does not name a script type; probe before trusting a zero. */
  needsScriptProbe: boolean
}

export interface XpubScanResult {
  confirmedSats: number
  scriptType: XpubScriptType
  usedAddresses: string[]
  scanned: number
  truncated: boolean
}

export type XpubScanInit = EsploraFetchInit & {
  scriptType?: XpubScriptType
  gapLimit?: number
  scanCap?: number
  onProgress?: (scanned: number) => void
}

const EXTENDED_PUB =
  /^(xpub|ypub|zpub)[1-9A-HJ-NP-Za-km-z]{100,120}$/

const SCRIPT_TYPES = new Set<XpubScriptType>(["p2wpkh", "p2sh-p2wpkh", "p2pkh"])

export function isXpubScriptType(value: unknown): value is XpubScriptType {
  return typeof value === "string" && SCRIPT_TYPES.has(value as XpubScriptType)
}

/**
 * Validate a pasted account extended public key. Private keys and seeds are
 * rejected. Output descriptors beyond a bare xpub/ypub/zpub are not supported
 * in this slice.
 */
export function xpubWatchError(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return "Enter an address or account xpub."
  if (/\s/.test(trimmed)) {
    return "Paste one address or account xpub. A seed is not accepted."
  }
  if (/^(xprv|yprv|zprv|tprv|uprv|vprv)/i.test(trimmed)) {
    return "Paste a public account key (xpub). A private key is not accepted."
  }
  if (/^[5KL9c]/.test(trimmed) && trimmed.length >= 51 && trimmed.length <= 52) {
    return "Paste a public account key (xpub). A private key is not accepted."
  }
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return "Paste a public account key (xpub). A private key is not accepted."
  }
  if (!EXTENDED_PUB.test(trimmed)) {
    return "That doesn't look like an account xpub."
  }
  try {
    parseAccountXpub(trimmed)
  } catch {
    return "That xpub could not be read."
  }
  return null
}

export function parseAccountXpub(value: string): ParsedAccountXpub {
  const descriptor = value.trim()
  const prefix = descriptor.slice(0, 4).toLowerCase()
  let scriptType: XpubScriptType
  let needsScriptProbe = false
  if (prefix === "ypub") scriptType = "p2sh-p2wpkh"
  else if (prefix === "zpub") scriptType = "p2wpkh"
  else if (prefix === "xpub") {
    scriptType = "p2wpkh"
    needsScriptProbe = true
  } else throw new Error("Unsupported extended public key")

  // HDKey only accepts BIP32 version bytes; rewrite SLIP-132 ypub/zpub first.
  const decoded = b58check.decode(descriptor)
  if (decoded.length !== 78) throw new Error("Invalid extended public key length")
  const asXpubBytes = new Uint8Array(decoded.length)
  asXpubBytes.set(XPUB_VERSION)
  asXpubBytes.set(decoded.slice(4), 4)
  const asXpub = b58check.encode(asXpubBytes)
  HDKey.fromExtendedKey(asXpub)
  return { descriptor, scriptType, needsScriptProbe }
}

function addressFromPubkey(publicKey: Uint8Array, scriptType: XpubScriptType): string {
  if (scriptType === "p2pkh") {
    const legacy = p2pkh(publicKey, NETWORK)
    if (!legacy.address) throw new Error("Could not derive address")
    return legacy.address
  }
  if (scriptType === "p2sh-p2wpkh") {
    const nested = p2sh(p2wpkh(publicKey, NETWORK), NETWORK)
    if (!nested.address) throw new Error("Could not derive address")
    return nested.address
  }
  const native = p2wpkh(publicKey, NETWORK)
  if (!native.address) throw new Error("Could not derive address")
  return native.address
}

function accountRoot(descriptor: string): HDKey {
  const parsed = parseAccountXpub(descriptor)
  const decoded = b58check.decode(parsed.descriptor)
  const asXpubBytes = new Uint8Array(decoded.length)
  asXpubBytes.set(XPUB_VERSION)
  asXpubBytes.set(decoded.slice(4), 4)
  return HDKey.fromExtendedKey(b58check.encode(asXpubBytes))
}

export function deriveWatchAddress(
  descriptor: string,
  branch: 0 | 1,
  index: number,
  scriptType?: XpubScriptType,
): string {
  const parsed = parseAccountXpub(descriptor)
  const type = scriptType ?? parsed.scriptType
  const child = accountRoot(descriptor).deriveChild(branch).deriveChild(index)
  if (!child.publicKey) throw new Error("Could not derive address")
  return addressFromPubkey(child.publicKey, type)
}

/**
 * Derive receive (`m/0/i`) and change (`m/1/i`) addresses for an account xpub.
 * Indexes run `0..limit-1` on each branch. Live scans use the gap limit instead.
 */
export function deriveWatchAddresses(
  descriptor: string,
  limit: number = XPUB_GAP_LIMIT,
  scriptType?: XpubScriptType,
): string[] {
  const out: string[] = []
  for (const branch of [0, 1] as const) {
    for (let i = 0; i < limit; i++) {
      out.push(deriveWatchAddress(descriptor, branch, i, scriptType))
    }
  }
  return out
}

/** Merge per-address nets so a wallet tx that hits several watched outs is one row. */
export function mergeChainMovements(
  rows: readonly AddressChainMovement[],
): AddressChainMovement[] {
  const byTx = new Map<string, AddressChainMovement>()
  for (const row of rows) {
    const prev = byTx.get(row.txid)
    if (!prev) {
      byTx.set(row.txid, { ...row })
      continue
    }
    prev.netSats += row.netSats
    if (prev.time == null) prev.time = row.time
    else if (row.time != null) prev.time = Math.max(prev.time, row.time)
  }
  return [...byTx.values()]
    .filter((row) => row.netSats !== 0)
    .sort((a, b) => (b.time ?? -1) - (a.time ?? -1))
}

async function mapInBatches<T, R>(
  items: readonly T[],
  batchSize: number,
  fn: (item: T) => Promise<R>,
): Promise<R[]> {
  const out: R[] = []
  for (let i = 0; i < items.length; i += batchSize) {
    const slice = items.slice(i, i + batchSize)
    const part = await Promise.all(slice.map(fn))
    out.push(...part)
  }
  return out
}

const PROBE_TYPES: readonly XpubScriptType[] = ["p2wpkh", "p2pkh", "p2sh-p2wpkh"]

async function probeBareXpubScriptType(
  descriptor: string,
  init?: XpubScanInit,
): Promise<XpubScriptType> {
  let best: { type: XpubScriptType; sats: number; used: number } | null = null
  for (const type of PROBE_TYPES) {
    const addresses = [
      deriveWatchAddress(descriptor, 0, 0, type),
      deriveWatchAddress(descriptor, 1, 0, type),
    ]
    const stats = await mapInBatches(addresses, 2, (address) =>
      fetchAddressWatchStats(address, init),
    )
    const sats = stats.reduce((sum, row) => sum + row.confirmedSats, 0)
    const used = stats.filter((row) => row.used).length
    if (!best || sats > best.sats || (sats === best.sats && used > best.used)) {
      best = { type, sats, used }
    }
  }
  if (best && (best.sats > 0 || best.used > 0)) return best.type
  return "p2wpkh"
}

async function resolveScriptType(
  descriptor: string,
  init?: XpubScanInit,
): Promise<XpubScriptType> {
  if (init?.scriptType && isXpubScriptType(init.scriptType)) return init.scriptType
  const parsed = parseAccountXpub(descriptor)
  if (!parsed.needsScriptProbe) return parsed.scriptType
  return probeBareXpubScriptType(descriptor, init)
}

async function scanBranch(
  descriptor: string,
  branch: 0 | 1,
  scriptType: XpubScriptType,
  init: XpubScanInit | undefined,
  scannedStart: number,
): Promise<{
  confirmedSats: number
  usedAddresses: string[]
  scanned: number
  truncated: boolean
}> {
  const gapLimit = init?.gapLimit ?? XPUB_GAP_LIMIT
  const scanCap = init?.scanCap ?? XPUB_SCAN_CAP
  let unusedRun = 0
  let index = 0
  let confirmedSats = 0
  let scanned = 0
  const usedAddresses: string[] = []

  while (index < scanCap && unusedRun < gapLimit) {
    const window = Math.min(gapLimit, scanCap - index)
    const addresses: string[] = []
    for (let offset = 0; offset < window; offset++) {
      addresses.push(deriveWatchAddress(descriptor, branch, index + offset, scriptType))
    }
    const stats = await mapInBatches(addresses, 5, (address) =>
      fetchAddressWatchStats(address, init),
    )
    for (let offset = 0; offset < addresses.length; offset++) {
      const address = addresses[offset]!
      const row = stats[offset]!
      scanned += 1
      init?.onProgress?.(scannedStart + scanned)
      confirmedSats += row.confirmedSats
      if (row.used) {
        unusedRun = 0
        usedAddresses.push(address)
      } else {
        unusedRun += 1
      }
      if (unusedRun >= gapLimit) {
        return {
          confirmedSats,
          usedAddresses,
          scanned,
          truncated: false,
        }
      }
    }
    index += window
  }

  return {
    confirmedSats,
    usedAddresses,
    scanned,
    truncated: unusedRun < gapLimit,
  }
}

/** Gap-limit scan of receive and change, with a hard cap per branch. */
export async function scanXpubWatch(
  descriptor: string,
  init?: XpubScanInit,
): Promise<XpubScanResult> {
  const scriptType = await resolveScriptType(descriptor, init)
  const receive = await scanBranch(descriptor, 0, scriptType, init, 0)
  const change = await scanBranch(descriptor, 1, scriptType, init, receive.scanned)
  return {
    confirmedSats: receive.confirmedSats + change.confirmedSats,
    scriptType,
    usedAddresses: [...receive.usedAddresses, ...change.usedAddresses],
    scanned: receive.scanned + change.scanned,
    truncated: receive.truncated || change.truncated,
  }
}

/** Sum confirmed sats across derived receive and change addresses. */
export async function fetchXpubConfirmedSats(
  descriptor: string,
  init?: XpubScanInit & { limit?: number },
): Promise<number> {
  if (init?.limit != null) {
    const scriptType = await resolveScriptType(descriptor, init)
    const addresses = deriveWatchAddresses(descriptor, init.limit, scriptType)
    const stats = await mapInBatches(addresses, 5, (address) =>
      fetchAddressWatchStats(address, init),
    )
    return stats.reduce((sum, row) => sum + row.confirmedSats, 0)
  }
  const scan = await scanXpubWatch(descriptor, init)
  return scan.confirmedSats
}

/** Recent confirmed movements across used addresses, newest first. */
export async function fetchXpubChainMovements(
  descriptor: string,
  init?: XpubScanInit & { limit?: number },
): Promise<AddressChainMovement[]> {
  let addresses: string[]
  if (init?.limit != null) {
    const scriptType = await resolveScriptType(descriptor, init)
    addresses = deriveWatchAddresses(descriptor, init.limit, scriptType)
  } else {
    const scan = await scanXpubWatch(descriptor, init)
    addresses = scan.usedAddresses
  }
  if (addresses.length === 0) return []
  const batches = await mapInBatches(addresses, 5, (address) =>
    fetchAddressChainMovements(address, init),
  )
  return mergeChainMovements(batches.flat())
}
