import { describe, expect, it } from "vitest"
import { buildTransactionPayload } from "@/lib/wallets/xpub-sync"
import { netOnChainSatsFromLedger } from "@/lib/wallets/ledger-runway-bridge"
import { computeRunwayNeed, type RunwayHoldingsInput } from "@/lib/runway-need"
import type { Transaction } from "@/lib/data"

/**
 * Integration: wallet sync produces ledger rows → runway need reads the same sats
 * as the budgeting ledger (not a separate stale wallet snapshot).
 */
describe("wallet → runway projection (integration)", () => {
  const wallet = {
    id: "w-runway",
    nickname: "Runway bridge",
    defaultEnvelopeId: "env-btc",
    receiveMode: "savings" as const,
    ledgerSource: "onchain_wallet" as const,
  }

  it("feeds imported on-chain credits into computeRunwayNeed.walletSats", () => {
    const credit = buildTransactionPayload({
      netSats: 150_000_000,
      blockTime: 1711929600,
      txid: "TX_RUNWAY_IN",
      blockHeight: 900_000,
      wallet,
      savingsEnvelopeId: "env-savings",
      btcPriceOnDate: 90_000,
    })
    const spend = buildTransactionPayload({
      netSats: -50_000_000,
      blockTime: 1712016000,
      txid: "TX_RUNWAY_OUT",
      blockHeight: 900_001,
      wallet,
      savingsEnvelopeId: "env-savings",
      btcPriceOnDate: 90_000,
    })

    const ledger: Pick<Transaction, "source" | "type" | "satsAmount">[] = [
      { source: credit.source, type: credit.type, satsAmount: credit.satsAmount },
      { source: spend.source, type: spend.type, satsAmount: spend.satsAmount },
    ]

    const walletSats = netOnChainSatsFromLedger(ledger)
    expect(walletSats).toBe(100_000_000)

    const holdings: RunwayHoldingsInput = {
      envelopeCashUsd: 25_000,
      walletSats,
    }

    const need = computeRunwayNeed({
      livingBaselineUsd: 4_000,
      plannedLines: [],
      scenarios: [],
      runwayIncomeUsd: 0,
      horizonMonths: 12,
      inflationRateYear: 0.04,
      stressPercent: 0.5,
      growthRateYear: null,
      riskAnswers: null,
      holdings,
      btcPriceUsd: 90_000,
      scenarioMode: "none",
    })

    expect(need.spendableSats).toBe(100_000_000)
    expect(need.btcMarkSats).toBe(100_000_000)
    expect(need.stackUsd).toBeCloseTo(25_000 + 90_000, 0)
    expect(need.monthsLeft).not.toBeNull()
    expect(Number.isFinite(need.monthsLeft!)).toBe(true)
  })

  it("keeps runway stable when BTC price is missing (0) — sync skips until priced", () => {
    const holdings: RunwayHoldingsInput = { envelopeCashUsd: 10_000, walletSats: 0 }
    const need = computeRunwayNeed({
      livingBaselineUsd: 3_000,
      plannedLines: [],
      scenarios: [],
      runwayIncomeUsd: 0,
      horizonMonths: 6,
      inflationRateYear: 0,
      stressPercent: 0.5,
      growthRateYear: null,
      riskAnswers: null,
      holdings,
      btcPriceUsd: 0,
      scenarioMode: "none",
    })
    expect(need.stackUsd).toBe(10_000)
    expect(Number.isFinite(need.monthsLeft ?? 0)).toBe(true)
  })
})