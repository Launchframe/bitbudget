import { describe, expect, it, beforeEach, afterEach, vi } from "vitest"
import {
  canMarkChainSendAsSpending,
  chainMovementCalendarDay,
  chainSendBtcPriceUsd,
  spendAmountUsdFromSend,
} from "@/lib/chain-spend"
import {
  clearAllChainActivityPurposes,
  getChainActivityPurposeSnapshot,
  purposeForTxid,
  setChainActivityPurpose,
} from "@/lib/chain-activity-purpose-store"

function installMemoryStorage() {
  const data = new Map<string, string>()
  const storage = {
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => {
      data.set(key, value)
    },
    removeItem: (key: string) => {
      data.delete(key)
    },
    clear: () => data.clear(),
    key: (index: number) => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size
    },
  }
  vi.stubGlobal("window", { localStorage: storage })
}

describe("spendAmountUsdFromSend", () => {
  it("prices a send and rejects receives or a missing price", () => {
    expect(spendAmountUsdFromSend({ netSats: -50_000_000, btcPriceUsd: 100_000 })).toBe(50_000)
    expect(spendAmountUsdFromSend({ netSats: 50_000_000, btcPriceUsd: 100_000 })).toBeNull()
    expect(spendAmountUsdFromSend({ netSats: -50_000_000, btcPriceUsd: null })).toBeNull()
    expect(spendAmountUsdFromSend({ netSats: -50_000_000, btcPriceUsd: 0 })).toBeNull()
  })

  it("rejects sub-cent dust after rounding to cents", () => {
    expect(spendAmountUsdFromSend({ netSats: -1, btcPriceUsd: 50_000 })).toBeNull()
    expect(spendAmountUsdFromSend({ netSats: -20, btcPriceUsd: 50_000 })).toBe(0.01)
  })
})

describe("chainSendBtcPriceUsd", () => {
  it("prefers historical price for the send day, then spot", () => {
    const getPriceOnDate = (date: string) => (date === "2020-05-11" ? 8_600 : 0)
    expect(
      chainSendBtcPriceUsd({
        unixSeconds: 1_589_184_000,
        todayIso: "2026-01-01",
        getPriceOnDate,
        spotBtcPriceUsd: 100_000,
      }),
    ).toBe(8_600)
    expect(
      chainSendBtcPriceUsd({
        unixSeconds: null,
        todayIso: "2026-01-01",
        getPriceOnDate: () => 0,
        spotBtcPriceUsd: 90_000,
      }),
    ).toBe(90_000)
    expect(
      chainSendBtcPriceUsd({
        unixSeconds: 1_589_184_000,
        todayIso: "2026-01-01",
        getPriceOnDate: () => 0,
        spotBtcPriceUsd: null,
      }),
    ).toBeNull()
  })
})

describe("canMarkChainSendAsSpending", () => {
  it("only allows an uncategorized send when a price exists", () => {
    expect(
      canMarkChainSendAsSpending({
        netSats: -50_000,
        purpose: "uncategorized",
        btcPriceUsd: 90_000,
      }),
    ).toBe(true)
    expect(
      canMarkChainSendAsSpending({
        netSats: -1,
        purpose: "spend",
        btcPriceUsd: 90_000,
      }),
    ).toBe(false)
    expect(
      canMarkChainSendAsSpending({
        netSats: -1,
        purpose: "sent_to_sell",
        btcPriceUsd: 90_000,
      }),
    ).toBe(false)
    expect(
      canMarkChainSendAsSpending({
        netSats: 1,
        purpose: "uncategorized",
        btcPriceUsd: 90_000,
      }),
    ).toBe(false)
  })
})

describe("chainMovementCalendarDay", () => {
  it("uses UTC calendar day or falls back to today", () => {
    expect(chainMovementCalendarDay(1_700_000_000, "2026-01-01")).toBe("2023-11-14")
    expect(chainMovementCalendarDay(null, "2026-01-01")).toBe("2026-01-01")
  })
})

describe("chain activity purpose store", () => {
  beforeEach(() => {
    installMemoryStorage()
    clearAllChainActivityPurposes()
  })
  afterEach(() => {
    clearAllChainActivityPurposes()
    vi.unstubAllGlobals()
  })

  it("stores a spend mark per user and clears on logout helper", () => {
    const txid = "a".repeat(64)
    setChainActivityPurpose("user_a", txid, { purpose: "spend", transactionId: "t1" })
    expect(purposeForTxid("user_a", txid)).toBe("spend")
    expect(purposeForTxid("user_b", txid)).toBe("uncategorized")
    expect(getChainActivityPurposeSnapshot("user_a")[txid]?.transactionId).toBe("t1")
    clearAllChainActivityPurposes()
    expect(purposeForTxid("user_a", txid)).toBe("uncategorized")
    setChainActivityPurpose("user_a", "__proto__", { purpose: "spend" })
    expect(purposeForTxid("user_a", "__proto__")).toBe("uncategorized")
  })
})
