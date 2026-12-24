/**
 * Classify a Runway watch paste as a single address or an account xpub.
 */

import { addressWatchError, canonicalBitcoinAddress } from "@/lib/esplora-address"
import { xpubWatchError } from "@/lib/xpub-watch"
import type { WatchKind } from "@/lib/wallet-watch-store"

export type WalletWatchInput =
  | { ok: true; kind: "address"; descriptor: string }
  | { ok: true; kind: "xpub"; descriptor: string }
  | { ok: false; error: string }

/** Accept one bitcoin address or one account xpub (xpub/ypub/zpub). */
export function parseWalletWatchInput(value: string): WalletWatchInput {
  const trimmed = value.trim()
  if (!trimmed) return { ok: false, error: "Enter an address or account xpub." }

  if (/^(xpub|ypub|zpub)/i.test(trimmed)) {
    const problem = xpubWatchError(trimmed)
    if (problem) return { ok: false, error: problem }
    return { ok: true, kind: "xpub", descriptor: trimmed }
  }

  const problem = addressWatchError(trimmed)
  if (problem) {
    // Soften the address-only copy when the field also accepts an xpub.
    if (/address/i.test(problem) && /key|seed/i.test(problem)) {
      return { ok: false, error: problem.replace(/Paste one address\./i, "Paste one address or account xpub.") }
    }
    if (problem === "That doesn't look like a bitcoin address.") {
      return { ok: false, error: "That doesn't look like a bitcoin address or account xpub." }
    }
    if (problem === "Enter an address.") {
      return { ok: false, error: "Enter an address or account xpub." }
    }
    return { ok: false, error: problem }
  }
  return { ok: true, kind: "address", descriptor: canonicalBitcoinAddress(trimmed) }
}

export function sameWatchDescriptor(
  kind: WatchKind,
  a: string,
  b: string,
): boolean {
  if (kind === "address") {
    return canonicalBitcoinAddress(a) === canonicalBitcoinAddress(b)
  }
  return a.trim() === b.trim()
}
