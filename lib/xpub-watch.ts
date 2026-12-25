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
  fetchAddressConfirmedSats,
  fetchAddressUsed,
  type AddressChainMovement,
} from "@/lib/esplora-address"

/** Electrum / BIP44 gap: stop after this many consecutive unused addresses per branch. */
export const XPUB_GAP_LIMIT = 20

/** @deprecated Use {@link XPUB_GAP_LIMIT}. Kept for tests that pin the gap window size. */
export const XPUB_SCAN_LIMIT = XPUB_GAP_LIMIT

/** Addresses per Esplora batch during a gap scan. */
export const XPUB_SCAN_BATCH_SIZE = 10

/** Hard cap on derived indexes per branch so a bad descriptor cannot loop forever. */
export const XPUB_MAX_DERIVE_INDEX = 200

const b58check = base58check(sha256)

const XPUB_VERSION = new Uint8Array([0x04, 0x88, 0xb2, 0x1e])

export type XpubScriptType = "p2wpkh" | "p2sh-p2wpkh" | "p2pkh"

/** Bare `xpub` may map to several script types; probe all every refresh (no pinning from dust). */
export const BARE_XPUB_SCRIPT_PROBE_ORDER: readonly XpubScriptType[] = [
  "p2wpkh",
  "p2pkh",
  "p2sh-p2wpkh",
]

export interface ParsedAccountXpub {
  /** Normalized descriptor stored on the watch (original trimmed string). */
  descriptor: string
  scriptType: XpubScriptType
}

const EXTENDED_PUB =
  /^(xpub|ypub|zpub)[1-9A-HJ-NP-Za-km-z]{100,120}$/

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
  if (prefix === "ypub") scriptType = "p2sh-p2wpkh"
  else if (prefix === "zpub" || prefix === "xpub") scriptType = "p2wpkh"
  else throw new Error("Unsupported extended public key")

  // HDKey only accepts BIP32 version bytes; rewrite SLIP-132 ypub/zpub first.
  const decoded = b58check.decode(descriptor)
  if (decoded.length !== 78) throw new Error("Invalid extended public key length")
  const asXpubBytes = new Uint8Array(decoded.length)
  asXpubBytes.set(XPUB_VERSION)
  asXpubBytes.set(decoded.slice(4), 4)
  const asXpub = b58check.encode(asXpubBytes)
  HDKey.fromExtendedKey(asXpub)
  return { descriptor, scriptType }
}

function accountHdRoot(descriptor: string): HDKey {
  const decoded = b58check.decode(descriptor.trim())
  const asXpubBytes = new Uint8Array(decoded.length)
  asXpubBytes.set(XPUB_VERSION)
  asXpubBytes.set(decoded.slice(4), 4)
  return HDKey.fromExtendedKey(b58check.encode(asXpubBytes))
}

function addressFromPubkey(publicKey: Uint8Array, scriptType: XpubScriptType): string {
  if (scriptType === "p2sh-p2wpkh") {
    const nested = p2sh(p2wpkh(publicKey, NETWORK), NETWORK)
    if (!nested.address) throw new Error("Could not derive address")
    return nested.address
  }
  if (scriptType === "p2pkh") {
    const legacy = p2pkh(publicKey, NETWORK)
    if (!legacy.address) throw new Error("Could not derive address")
    return legacy.address
  }
  const native = p2wpkh(publicKey, NETWORK)
  if (!native.address) throw new Error("Could not derive address")
  return native.address
}

export function deriveWatchAddressAt(
  descriptor: string,
  branch: 0 | 1,
  index: number,
  scriptType: XpubScriptType,
): string {
  const root = accountHdRoot(descriptor)
  const child = root.deriveChild(branch).deriveChild(index)
  if (!child.publicKey) throw new Error("Could not derive address")
  return addressFromPubkey(child.publicKey, scriptType)
}

/**
 * Derive receive (`m/0/i`) and change (`m/1/i`) addresses for an account xpub.
 * Indexes run `0..limit-1` on each branch (fixed window — for tests).
 */
export function deriveWatchAddresses(
  descriptor: string,
  limit: number = XPUB_GAP_LIMIT,
  scriptType?: XpubScriptType,
): string[] {
  const parsed = parseAccountXpub(descriptor)
  const type = scriptType ?? parsed.scriptType
  const out: string[] = []
  for (const branch of [0, 1] as const) {
    for (let i = 0; i < limit; i++) {
      out.push(deriveWatchAddressAt(descriptor, branch, i, type))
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

export type XpubScanInit = {
  fetchFn?: typeof fetch
  baseUrl?: string
  /** Override gap limit (default {@link XPUB_GAP_LIMIT}). */
  gapLimit?: number
  /** Override max index per branch (default {@link XPUB_MAX_DERIVE_INDEX}). */
  maxIndex?: number
  scriptType?: XpubScriptType
}

export interface GapScanResult {
  addresses: string[]
  anyUsed: boolean
  scriptType: XpubScriptType
}

async function gapScanBranch(
  descriptor: string,
  branch: 0 | 1,
  scriptType: XpubScriptType,
  init: XpubScanInit,
): Promise<{ addresses: string[]; anyUsed: boolean }> {
  const gapLimit = init.gapLimit ?? XPUB_GAP_LIMIT
  const maxIndex = init.maxIndex ?? XPUB_MAX_DERIVE_INDEX
  const addresses: string[] = []
  let consecutiveUnused = 0
  let index = 0
  let anyUsed = false

  while (consecutiveUnused < gapLimit && index < maxIndex) {
    const batchEnd = Math.min(index + XPUB_SCAN_BATCH_SIZE, maxIndex)
    const batchAddresses: string[] = []
    for (let i = index; i < batchEnd; i++) {
      batchAddresses.push(deriveWatchAddressAt(descriptor, branch, i, scriptType))
    }
    const usedFlags = await mapInBatches(batchAddresses, 5, (address) =>
      fetchAddressUsed(address, init),
    )
    let reachedGap = false
    for (let j = 0; j < batchAddresses.length; j++) {
      addresses.push(batchAddresses[j]!)
      if (usedFlags[j]) {
        anyUsed = true
        consecutiveUnused = 0
      } else {
        consecutiveUnused++
        if (consecutiveUnused >= gapLimit) {
          reachedGap = true
          break
        }
      }
    }
    if (reachedGap) break
    index = batchEnd
  }

  return { addresses, anyUsed }
}

/** Gap-limit scan on receive and change for the given script type. */
export async function gapScanWatchAddresses(
  descriptor: string,
  init?: XpubScanInit,
): Promise<GapScanResult> {
  const parsed = parseAccountXpub(descriptor)
  const scriptType = init?.scriptType ?? parsed.scriptType
  const combined: string[] = []
  let anyUsed = false
  for (const branch of [0, 1] as const) {
    const part = await gapScanBranch(descriptor, branch, scriptType, init ?? {})
    combined.push(...part.addresses)
    if (part.anyUsed) anyUsed = true
  }
  return { addresses: combined, anyUsed, scriptType }
}

function unionGapScanAddresses(parts: readonly GapScanResult[]): string[] {
  const seen = new Set<string>()
  const out: string[] = []
  for (const part of parts) {
    for (const address of part.addresses) {
      if (seen.has(address)) continue
      seen.add(address)
      out.push(address)
    }
  }
  return out
}

/**
 * Discover addresses for an account xpub. Bare `xpub` keys probe native segwit,
 * legacy P2PKH, and nested P2SH-P2WPKH on every scan so unsolicited dust on one
 * type cannot hide balances on another.
 */
export async function discoverWatchAddresses(
  descriptor: string,
  init?: XpubScanInit,
): Promise<GapScanResult> {
  const trimmed = descriptor.trim()
  const prefix = trimmed.slice(0, 4).toLowerCase()
  if (prefix !== "xpub") {
    return gapScanWatchAddresses(descriptor, init)
  }

  const scans: GapScanResult[] = []
  for (const scriptType of BARE_XPUB_SCRIPT_PROBE_ORDER) {
    scans.push(await gapScanWatchAddresses(descriptor, { ...init, scriptType }))
  }
  const anyUsed = scans.some((scan) => scan.anyUsed)
  return {
    addresses: unionGapScanAddresses(scans),
    anyUsed,
    scriptType: "p2wpkh",
  }
}

async function addressesForXpubFetch(
  descriptor: string,
  init?: XpubScanInit & { limit?: number },
): Promise<string[]> {
  if (init?.limit != null) {
    return deriveWatchAddresses(descriptor, init.limit, init.scriptType)
  }
  const discovered = await discoverWatchAddresses(descriptor, init)
  return discovered.addresses
}

/** Sum confirmed sats across derived receive and change addresses. */
export async function fetchXpubConfirmedSats(
  descriptor: string,
  init?: XpubScanInit & { limit?: number },
): Promise<number> {
  const addresses = await addressesForXpubFetch(descriptor, init)
  const sats = await mapInBatches(addresses, 5, (address) =>
    fetchAddressConfirmedSats(address, init),
  )
  return sats.reduce((sum, n) => sum + n, 0)
}

/** Recent confirmed movements across the scanned addresses, newest first. */
export async function fetchXpubChainMovements(
  descriptor: string,
  init?: XpubScanInit & { limit?: number },
): Promise<AddressChainMovement[]> {
  const addresses = await addressesForXpubFetch(descriptor, init)
  const batches = await mapInBatches(addresses, 5, (address) =>
    fetchAddressChainMovements(address, init),
  )
  return mergeChainMovements(batches.flat())
}