import { describe, expect, it, beforeEach, afterEach, vi } from "vitest"
import {
  canMarkChainSendAsSpending,
  chainMovementCalendarDay,
  chainSpendPriceUsd,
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

  it("drops a send that rounds to zero cents", () => {
    // 1 sat at $100,000 is $0.001, which rounds to $0.00.
    expect(spendAmountUsdFromSend({ netSats: -1, btcPriceUsd: 100_000 })).toBeNull()
    expect(
      canMarkChainSendAsSpending({
        netSats: -1,
        purpose: "uncategorized",
        btcPriceUsd: 100_000,
      }),
    ).toBe(false)
  })
})

describe("chainSpendPriceUsd", () => {
  it("prefers the send-day price and falls back to spot", () => {
    expect(
      chainSpendPriceUsd({
        day: "2024-01-02",
        currentPriceUsd: 90_000,
        getPriceOnDate: (day) => (day === "2024-01-02" ? 40_000 : 0),
      }),
    ).toBe(40_000)
    expect(
      chainSpendPriceUsd({
        day: "2024-01-02",
        currentPriceUsd: 90_000,
        getPriceOnDate: () => 0,
      }),
    ).toBe(90_000)
    expect(
      chainSpendPriceUsd({
        day: "2024-01-02",
        currentPriceUsd: null,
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
    setChainActivityPurpose("user_a", "txid1", { purpose: "spend", transactionId: "t1" })
    expect(purposeForTxid("user_a", "txid1")).toBe("spend")
    expect(purposeForTxid("user_b", "txid1")).toBe("uncategorized")
    expect(getChainActivityPurposeSnapshot("user_a").txid1?.transactionId).toBe("t1")
    clearAllChainActivityPurposes()
    expect(purposeForTxid("user_a", "txid1")).toBe("uncategorized")
  })
})
