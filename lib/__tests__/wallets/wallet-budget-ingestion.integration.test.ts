// @vitest-environment jsdom
import "fake-indexeddb/auto"
import { afterEach, beforeEach, describe, expect, it } from "vitest"
import { webcrypto } from "node:crypto"
import { EsploraClient, type EsploraTx, type FetchLike } from "@/lib/wallets/esplora-client"
import { runSync, type WatchSource } from "@/lib/wallets/xpub-sync"
import { clearWalletDb, getImportedTxidsForWallet } from "@/lib/wallets/xpub-cache"
import { buildDailyCashFlowDeltas } from "@/lib/cash-flow-series"
import type { Transaction } from "@/lib/data"

beforeEach(async () => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
  await clearWalletDb("budget-int-user")
})

const ADDR = "tb1p-integration-receive"
const source: WatchSource = {
  id: "custody:wallet-int",
  nickname: "Integration wallet",
  gapLimit: 2,
  defaultEnvelopeId: "env-spend",
  receiveMode: "envelope",
  explorerBaseUrl: "https://mempool.space/signet",
  ledgerSource: "onchain_wallet",
  deriveAddress: (chain, index) => (chain === 0 && index === 0 ? ADDR : `tb1p-unused-${chain}-${index}`),
}

function mockFetcher(txsByAddr: Map<string, EsploraTx[]>): FetchLike {
  return async (url) => {
    if (url.endsWith("/api/blocks/tip/height")) {
      return { ok: true, status: 200, text: async () => "100", json: async () => 100 }
    }
    const info = url.match(/\/api\/address\/([^/]+)$/)
    if (info) {
      const addr = info[1]!
      const count = txsByAddr.get(addr)?.length ?? 0
      const empty = { funded_txo_count: 0, funded_txo_sum: 0, spent_txo_count: 0, spent_txo_sum: 0, tx_count: 0 }
      const stats = { ...empty, tx_count: count, funded_txo_count: count }
      return {
        ok: true,
        status: 200,
        text: async () => "",
        json: async () => ({ address: addr, chain_stats: stats, mempool_stats: empty }),
      }
    }
    const txsMatch = url.match(/\/api\/address\/([^/]+)\/txs$/)
    if (txsMatch) {
      const addr = txsMatch[1]!
      return {
        ok: true,
        status: 200,
        text: async () => "",
        json: async () => txsByAddr.get(addr) ?? [],
      }
    }
    throw new Error(`unexpected url ${url}`)
  }
}

describe("wallet → budgeting ingestion (integration)", () => {
  let ledger: Array<Omit<Transaction, "id">>

  afterEach(() => {
    ledger = []
  })

  it("imports confirmed receives into envelope + cash-flow reporting; skips mempool until confirmed", async () => {
    const confirmed: EsploraTx = {
      txid: "TX_CONFIRMED",
      version: 1,
      size: 1,
      weight: 1,
      fee: 0,
      vin: [{ txid: "p", vout: 0, prevout: { scriptpubkey_address: "external", value: 50_000 } }],
      vout: [{ scriptpubkey_address: ADDR, value: 50_000 }],
      status: { confirmed: true, block_height: 50, block_time: 1711929600 },
    }
    const mempool: EsploraTx = {
      ...confirmed,
      txid: "TX_PENDING",
      status: { confirmed: false },
    }
    const client = new EsploraClient({
      baseUrl: source.explorerBaseUrl,
      fetchImpl: mockFetcher(new Map([[ADDR, [confirmed, mempool]]])),
      minRequestSpacingMs: 0,
    })

    ledger = []
    const res = await runSync({
      userId: "budget-int-user",
      wallet: source,
      savingsEnvelopeId: "env-savings",
      client,
      getPriceOnDate: () => 80_000,
      saveTransaction: async (txn) => {
        ledger.push(txn)
        return `srv-${ledger.length}`
      },
    })

    expect(res.txsImported).toBe(1)
    expect(ledger).toHaveLength(1)
    expect(ledger[0]!.source).toBe("onchain_wallet")
    expect(ledger[0]!.type).toBe("credit")
    expect(ledger[0]!.envelopeId).toBe("env-spend")
    expect(ledger[0]!.date).toBe("2024-04-01")
    expect(ledger[0]!.satsAmount).toBe(50_000)

    const deltas = buildDailyCashFlowDeltas(
      ledger.map((t, i) => ({ ...t, id: `id-${i}` })),
    )
    expect(deltas.get("2024-04-01")).toBeCloseTo(ledger[0]!.amount, 6)

    const imported = await getImportedTxidsForWallet("budget-int-user", source.id)
    expect(imported.some((r) => r.txid === "TX_CONFIRMED" && r.bitbudgetTxnId)).toBe(true)
    expect(imported.some((r) => r.txid === "TX_PENDING")).toBe(false)
  })

  it("does not leave a poisoned cache when price is zero (cold cache) and retries after prices load", async () => {
    const tx: EsploraTx = {
      txid: "TX_RETRY_PRICE",
      version: 1,
      size: 1,
      weight: 1,
      fee: 0,
      vin: [{ txid: "p", vout: 0, prevout: { scriptpubkey_address: "external", value: 10_000 } }],
      vout: [{ scriptpubkey_address: ADDR, value: 10_000 }],
      status: { confirmed: true, block_height: 51, block_time: 1712016000 },
    }
    const client = new EsploraClient({
      baseUrl: source.explorerBaseUrl,
      fetchImpl: mockFetcher(new Map([[ADDR, [tx]]])),
      minRequestSpacingMs: 0,
    })
    ledger = []
    let price = 0
    const base = {
      userId: "budget-int-user",
      wallet: source,
      savingsEnvelopeId: "env-savings",
      client,
      getPriceOnDate: () => price,
      saveTransaction: async (txn: Omit<Transaction, "id">) => {
        ledger.push(txn)
        return "srv-retry"
      },
    }

    const cold = await runSync(base)
    expect(cold.txsImported).toBe(0)
    expect(ledger).toHaveLength(0)
    expect(await getImportedTxidsForWallet("budget-int-user", source.id)).toHaveLength(0)

    price = 75_000
    const warm = await runSync(base)
    expect(warm.txsImported).toBe(1)
    expect(ledger[0]!.satsAmount).toBe(10_000)
  })

  it("concurrent sync passes dedupe: only one ledger row when saveTransaction is slow", async () => {
    const tx: EsploraTx = {
      txid: "TX_CONCURRENT",
      version: 1,
      size: 1,
      weight: 1,
      fee: 0,
      vin: [{ txid: "p", vout: 0, prevout: { scriptpubkey_address: "external", value: 5_000 } }],
      vout: [{ scriptpubkey_address: ADDR, value: 5_000 }],
      status: { confirmed: true, block_height: 52, block_time: 1712102400 },
    }
    const client = new EsploraClient({
      baseUrl: source.explorerBaseUrl,
      fetchImpl: mockFetcher(new Map([[ADDR, [tx]]])),
      minRequestSpacingMs: 0,
    })

    let writes = 0
    const saveTransaction = async (txn: Omit<Transaction, "id">) => {
      writes += 1
      await new Promise((r) => setTimeout(r, 25))
      ledger.push(txn)
      return `srv-${writes}`
    }

    const base = {
      userId: "budget-int-user",
      wallet: source,
      savingsEnvelopeId: "env-savings",
      client,
      getPriceOnDate: () => 60_000,
      saveTransaction,
    }

    ledger = []
    const [r1, r2] = await Promise.all([runSync(base), runSync(base)])
    expect(writes).toBe(1)
    expect(ledger).toHaveLength(1)
    expect(r1.txsImported + r2.txsImported).toBe(1)
  })
})