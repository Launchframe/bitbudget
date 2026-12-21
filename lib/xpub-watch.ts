/**
 * Browser-only account xpub → receive/change addresses for Runway watches.
 * Seeds and private keys stay rejected. Lookups still go to Esplora from the
 * browser; BitBudget never receives the descriptor.
 */

import { HDKey } from "@scure/bip32"
import { base58check } from "@scure/base"
import { sha256 } from "@noble/hashes/sha2.js"
import { NETWORK, p2sh, p2wpkh } from "@scure/btc-signer"
import {
  fetchAddressChainMovements,
  fetchAddressConfirmedSats,
  type AddressChainMovement,
} from "@/lib/esplora-address"

const b58check = base58check(sha256)

/** How many receive and change addresses to scan (Electrum-style gap). */
export const XPUB_SCAN_LIMIT = 20

const XPUB_VERSION = new Uint8Array([0x04, 0x88, 0xb2, 0x1e])

export type XpubScriptType = "p2wpkh" | "p2sh-p2wpkh"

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

function addressFromPubkey(publicKey: Uint8Array, scriptType: XpubScriptType): string {
  if (scriptType === "p2sh-p2wpkh") {
    const nested = p2sh(p2wpkh(publicKey, NETWORK), NETWORK)
    if (!nested.address) throw new Error("Could not derive address")
    return nested.address
  }
  const native = p2wpkh(publicKey, NETWORK)
  if (!native.address) throw new Error("Could not derive address")
  return native.address
}

/**
 * Derive receive (`m/0/i`) and change (`m/1/i`) addresses for an account xpub.
 * Indexes run `0..limit-1` on each branch.
 */
export function deriveWatchAddresses(
  descriptor: string,
  limit: number = XPUB_SCAN_LIMIT,
): string[] {
  const parsed = parseAccountXpub(descriptor)
  const decoded = b58check.decode(parsed.descriptor)
  const asXpubBytes = new Uint8Array(decoded.length)
  asXpubBytes.set(XPUB_VERSION)
  asXpubBytes.set(decoded.slice(4), 4)
  const root = HDKey.fromExtendedKey(b58check.encode(asXpubBytes))
  const out: string[] = []
  for (const branch of [0, 1] as const) {
    const branchKey = root.deriveChild(branch)
    for (let i = 0; i < limit; i++) {
      const child = branchKey.deriveChild(i)
      if (!child.publicKey) continue
      out.push(addressFromPubkey(child.publicKey, parsed.scriptType))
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

/** Sum confirmed sats across derived receive and change addresses. */
export async function fetchXpubConfirmedSats(
  descriptor: string,
  init?: { fetchFn?: typeof fetch; baseUrl?: string; limit?: number },
): Promise<number> {
  const addresses = deriveWatchAddresses(descriptor, init?.limit ?? XPUB_SCAN_LIMIT)
  const sats = await mapInBatches(addresses, 5, (address) =>
    fetchAddressConfirmedSats(address, init),
  )
  return sats.reduce((sum, n) => sum + n, 0)
}

/** Recent confirmed movements across the scanned addresses, newest first. */
export async function fetchXpubChainMovements(
  descriptor: string,
  init?: { fetchFn?: typeof fetch; baseUrl?: string; limit?: number },
): Promise<AddressChainMovement[]> {
  const addresses = deriveWatchAddresses(descriptor, init?.limit ?? XPUB_SCAN_LIMIT)
  const batches = await mapInBatches(addresses, 5, (address) =>
    fetchAddressChainMovements(address, init),
  )
  return mergeChainMovements(batches.flat())
}
