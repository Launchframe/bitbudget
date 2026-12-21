import { describe, expect, it, vi } from "vitest"
import {
  deriveWatchAddresses,
  mergeChainMovements,
  parseAccountXpub,
  xpubWatchError,
  XPUB_SCAN_LIMIT,
} from "@/lib/xpub-watch"
import { parseWalletWatchInput } from "@/lib/wallet-watch-input"

/** BIP32 test vector account-level xpub (depth 3). */
const TEST_XPUB =
  "xpub6D4BDPcP2GT577Vvch3R8wDkScZWzQzMMUm3PWbmWvVJrZwQY4VUNgqFJPMM3No2dFDFGTsxxpG5uJh7n7epu4trkrX7x7DogT5Uv6fcLW5"

describe("xpubWatchError", () => {
  it("accepts a mainnet account xpub", () => {
    expect(xpubWatchError(TEST_XPUB)).toBeNull()
  })

  it("rejects private keys and seeds", () => {
    expect(xpubWatchError("xprv9s21ZrQH143K3")).toMatch(/private/i)
    expect(xpubWatchError("abandon abandon abandon")).toMatch(/seed/i)
  })
})

describe("parseAccountXpub / deriveWatchAddresses", () => {
  it("derives native-segwit receive and change addresses", () => {
    const parsed = parseAccountXpub(TEST_XPUB)
    expect(parsed.scriptType).toBe("p2wpkh")
    const addresses = deriveWatchAddresses(TEST_XPUB, 2)
    expect(addresses).toHaveLength(4)
    expect(addresses[0]).toMatch(/^bc1q/)
    expect(addresses[2]).toMatch(/^bc1q/)
    expect(new Set(addresses).size).toBe(4)
  })

  it("defaults to the Electrum-style scan window", () => {
    expect(deriveWatchAddresses(TEST_XPUB)).toHaveLength(XPUB_SCAN_LIMIT * 2)
  })
})

describe("mergeChainMovements", () => {
  it("sums nets for the same txid across addresses", () => {
    const merged = mergeChainMovements([
      { txid: "aa", time: 100, netSats: -50_000 },
      { txid: "aa", time: 100, netSats: 10_000 },
      { txid: "bb", time: 200, netSats: 5_000 },
    ])
    expect(merged).toEqual([
      { txid: "bb", time: 200, netSats: 5_000 },
      { txid: "aa", time: 100, netSats: -40_000 },
    ])
  })
})

describe("parseWalletWatchInput", () => {
  it("classifies an address and an xpub", () => {
    const address = parseWalletWatchInput("bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4")
    expect(address).toEqual({
      ok: true,
      kind: "address",
      descriptor: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
    })
    const xpub = parseWalletWatchInput(TEST_XPUB)
    expect(xpub).toEqual({ ok: true, kind: "xpub", descriptor: TEST_XPUB })
  })

  it("still rejects an address-box seed", () => {
    expect(parseWalletWatchInput("abandon abandon abandon abandon").ok).toBe(false)
  })
})

describe("fetch helpers (mocked Esplora)", () => {
  it("sums confirmed sats across derived addresses", async () => {
    const { fetchXpubConfirmedSats } = await import("@/lib/xpub-watch")
    const fetchFn = vi.fn(async (url: string) => {
      const address = decodeURIComponent(String(url).split("/address/")[1] ?? "")
      return {
        ok: true,
        json: async () => ({
          address,
          chain_stats: { funded_txo_sum: 1_000, spent_txo_sum: 0 },
          mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
        }),
      }
    })
    const sats = await fetchXpubConfirmedSats(TEST_XPUB, {
      fetchFn: fetchFn as unknown as typeof fetch,
      limit: 1,
    })
    // 1 receive + 1 change
    expect(sats).toBe(2_000)
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })
})
