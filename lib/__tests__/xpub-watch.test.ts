import { describe, expect, it, vi } from "vitest"
import {
  deriveWatchAddressAt,
  deriveWatchAddresses,
  discoverWatchAddresses,
  gapScanWatchAddresses,
  mergeChainMovements,
  parseAccountXpub,
  xpubWatchError,
  XPUB_GAP_LIMIT,
  XPUB_SCAN_LIMIT,
} from "@/lib/xpub-watch"
import { parseWalletWatchInput } from "@/lib/wallet-watch-input"

/** BIP32 test vector account-level xpub (depth 3). */
const TEST_XPUB =
  "xpub6D4BDPcP2GT577Vvch3R8wDkScZWzQzMMUm3PWbmWvVJrZwQY4VUNgqFJPMM3No2dFDFGTsxxpG5uJh7n7epu4trkrX7x7DogT5Uv6fcLW5"

function esploraAddressMock(
  opts: {
    used?: (address: string) => boolean
    funded?: (address: string) => number
  } = {},
) {
  return vi.fn(async (url: string) => {
    const address = decodeURIComponent(String(url).split("/address/")[1]?.split("/")[0] ?? "")
    const used = opts.used?.(address) ?? false
    const funded = opts.funded?.(address) ?? (used ? 1_000 : 0)
    return {
      ok: true,
      json: async () => ({
        address,
        chain_stats: {
          funded_txo_sum: funded,
          spent_txo_sum: 0,
          funded_txo_count: used ? 1 : 0,
          spent_txo_count: 0,
        },
        mempool_stats: { funded_txo_sum: 0, spent_txo_sum: 0 },
      }),
    }
  })
}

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

  it("derives legacy P2PKH when asked", () => {
    const addr = deriveWatchAddressAt(TEST_XPUB, 0, 0, "p2pkh")
    expect(addr).toMatch(/^1/)
  })

  it("defaults to the gap window size for fixed derivation", () => {
    expect(deriveWatchAddresses(TEST_XPUB)).toHaveLength(XPUB_SCAN_LIMIT * 2)
    expect(XPUB_SCAN_LIMIT).toBe(XPUB_GAP_LIMIT)
  })
})

describe("gapScanWatchAddresses", () => {
  it("stops after gap-limit consecutive unused addresses per branch", async () => {
    const fetchFn = esploraAddressMock()
    const result = await gapScanWatchAddresses(TEST_XPUB, {
      fetchFn: fetchFn as unknown as typeof fetch,
      gapLimit: 3,
      maxIndex: 50,
    })
    expect(result.anyUsed).toBe(false)
    // 3 unused receive + 3 unused change
    expect(result.addresses).toHaveLength(6)
  })

  it("extends the scan past early unused addresses when later ones are used", async () => {
    const usedNative = deriveWatchAddressAt(TEST_XPUB, 0, 5, "p2wpkh")
    const usedSet = new Set([usedNative])
    const fetchFn = esploraAddressMock({
      used: (address) => usedSet.has(address),
    })
    const result = await gapScanWatchAddresses(TEST_XPUB, {
      fetchFn: fetchFn as unknown as typeof fetch,
      gapLimit: 6,
      maxIndex: 30,
    })
    expect(result.anyUsed).toBe(true)
    expect(result.addresses.length).toBeGreaterThan(8)
    expect(result.addresses).toContain(usedNative)
  })
})

describe("discoverWatchAddresses / bare xpub", () => {
  it("falls back to P2PKH when native segwit shows no on-chain use", async () => {
    const legacyAddr = deriveWatchAddressAt(TEST_XPUB, 0, 0, "p2pkh")
    const fetchFn = esploraAddressMock({
      used: (address) => address === legacyAddr,
    })
    const result = await discoverWatchAddresses(TEST_XPUB, {
      fetchFn: fetchFn as unknown as typeof fetch,
      gapLimit: 3,
      maxIndex: 20,
    })
    expect(result.scriptType).toBe("p2pkh")
    expect(result.addresses).toContain(legacyAddr)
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
    const fetchFn = esploraAddressMock({ used: () => true, funded: () => 1_000 })
    const sats = await fetchXpubConfirmedSats(TEST_XPUB, {
      fetchFn: fetchFn as unknown as typeof fetch,
      limit: 1,
    })
    // 1 receive + 1 change
    expect(sats).toBe(2_000)
    expect(fetchFn).toHaveBeenCalledTimes(2)
  })
})