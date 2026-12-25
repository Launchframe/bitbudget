import { describe, expect, it, vi } from "vitest"
import {
  deriveWatchAddressAt,
  fetchXpubConfirmedSats,
} from "@/lib/xpub-watch"

const TEST_XPUB =
  "xpub6D4BDPcP2GT577Vvch3R8wDkScZWzQzMMUm3PWbmWvVJrZwQY4VUNgqFJPMM3No2dFDFGTsxxpG5uJh7n7epu4trkrX7x7DogT5Uv6fcLW5"

describe("bare xpub multi-script probe (dust on native index 0)", () => {
  it("includes legacy P2PKH balance even when native segwit index 0 only has dust", async () => {
    const nativeReceive0 = deriveWatchAddressAt(TEST_XPUB, 0, 0, "p2wpkh")
    const legacyReceive0 = deriveWatchAddressAt(TEST_XPUB, 0, 0, "p2pkh")

    const fetchFn = vi.fn(async (url: string) => {
      const address = decodeURIComponent(String(url).split("/address/")[1]?.split("/")[0] ?? "")
      const dustOnNative = address === nativeReceive0
      const legacyFunds = address === legacyReceive0
      const used = dustOnNative || legacyFunds
      const funded = legacyFunds ? 2_000_000 : dustOnNative ? 546 : 0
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

    const sats = await fetchXpubConfirmedSats(TEST_XPUB, {
      fetchFn: fetchFn as unknown as typeof fetch,
      gapLimit: 3,
      maxIndex: 8,
    })

    expect(sats).toBeGreaterThanOrEqual(2_000_000)
  })
})