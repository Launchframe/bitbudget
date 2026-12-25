import { describe, expect, it } from "vitest"
import {
  buildTransactionPayload,
  isImportableBtcPriceUsd,
  unixSecondsToIsoDate,
} from "@/lib/wallets/xpub-sync"
import { netOnChainSatsFromLedger } from "@/lib/wallets/ledger-runway-bridge"
import { isCashInflowCredit } from "@/lib/cash-flow-series"
import type { Transaction } from "@/lib/data"

const wallet = {
  id: "w1",
  nickname: "Test",
  defaultEnvelopeId: "env-spend",
  receiveMode: "savings" as const,
  ledgerSource: "onchain_wallet" as const,
}

describe("isImportableBtcPriceUsd", () => {
  it("rejects zero, negative, NaN, and Infinity", () => {
    expect(isImportableBtcPriceUsd(0)).toBe(false)
    expect(isImportableBtcPriceUsd(-1)).toBe(false)
    expect(isImportableBtcPriceUsd(Number.NaN)).toBe(false)
    expect(isImportableBtcPriceUsd(Number.POSITIVE_INFINITY)).toBe(false)
    expect(isImportableBtcPriceUsd(70_000)).toBe(true)
  })
})

describe("buildTransactionPayload — numeric and price guards", () => {
  const base = {
    netSats: 21_000_000,
    blockTime: 1711929600,
    txid: "abc",
    blockHeight: 800_000,
    wallet,
    savingsEnvelopeId: "env-sav",
    btcPriceOnDate: 100_000,
  }

  it("accepts 1 sat with a positive price", () => {
    const p = buildTransactionPayload({ ...base, netSats: 1 })
    expect(p.satsAmount).toBe(1)
    expect(p.amount).toBeGreaterThan(0)
    expect(p.amount).toBeCloseTo(0.001, 8)
  })

  it("throws on non-integer netSats, bad price, or zero USD", () => {
    expect(() => buildTransactionPayload({ ...base, netSats: 1.5 })).toThrow(/integer/)
    expect(() => buildTransactionPayload({ ...base, btcPriceOnDate: 0 })).toThrow(/greater than zero/)
    expect(() => buildTransactionPayload({ ...base, btcPriceOnDate: Number.NaN })).toThrow(/greater than zero/)
  })
})

describe("unixSecondsToIsoDate — UTC calendar alignment", () => {
  it("uses the UTC block day (not local) for month bucketing inputs", () => {
    // 2024-03-31T23:59:59Z — still March 31 in UTC
    expect(unixSecondsToIsoDate(1711929599)).toBe("2024-03-31")
    expect(unixSecondsToIsoDate(1711929600)).toBe("2024-04-01")
  })
})

describe("netOnChainSatsFromLedger", () => {
  it("nets credits and expenses from on-chain sources only", () => {
    const rows = [
      { source: "onchain_wallet" as const, type: "credit" as const, satsAmount: 100_000 },
      { source: "onchain_wallet" as const, type: "expense" as const, satsAmount: 40_000 },
      { source: "manual" as const, type: "credit" as const, satsAmount: 1_000_000 },
      { source: "onchain_xpub" as const, type: "expense" as const, satsAmount: null },
    ]
    expect(netOnChainSatsFromLedger(rows)).toBe(60_000)
  })
})

describe("budget reporting — on-chain credits as cash inflows", () => {
  it("classifies FROST/custody wallet credits for the dashboard series", () => {
    const txn: Pick<Transaction, "type" | "source" | "amount" | "date" | "excludeFromMainHistory"> = {
      type: "credit",
      source: "onchain_wallet",
      amount: 120,
      date: "2024-04-01",
      excludeFromMainHistory: false,
    }
    expect(isCashInflowCredit(txn)).toBe(true)
  })
})