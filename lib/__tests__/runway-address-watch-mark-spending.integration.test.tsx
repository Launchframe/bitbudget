// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { RunwayAddressWatch } from "@/components/runway-address-watch"
import {
  chainActivityPurposeStorageKey,
  clearAllChainActivityPurposes,
  getChainActivityPurposeSnapshot,
} from "@/lib/chain-activity-purpose-store"
import { clearAllWalletWatches, writeWalletWatches, type WalletWatch } from "@/lib/wallet-watch-store"

const TXID = "c".repeat(64)
let resolveAddTransaction: ((ok: boolean) => void) | undefined

vi.mock("@/lib/btc-price-context", () => ({
  useBtcPrices: () => ({
    currentPrice: 100_000,
    getPriceOnDate: () => 100_000,
    priceHistory: [],
    satsPerDollar: 1000,
    loading: false,
    backfillStatus: "complete" as const,
    calculateOpportunityCost: () => 0,
  }),
}))

vi.mock("@/lib/app-context", () => ({
  useApp: () => ({
    currentUserId: "user-1",
    addTransaction: () =>
      new Promise<boolean>((resolve) => {
        resolveAddTransaction = resolve
      }),
    discretionaryEnvelopes: [{ id: "env-1" }],
    activeEnvelopes: [{ id: "env-1", systemRole: "discretionary" }],
  }),
}))

function esploraMock() {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => ({
      ok: true,
      json: async () => {
        if (String(url).includes("/txs")) {
          const addr = "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4"
          return [
            {
              txid: TXID,
              status: { confirmed: true, block_time: 1_700_000_000 },
              vin: [{ prevout: { scriptpubkey_address: addr, value: 50_000 } }],
              vout: [{ scriptpubkey_address: "bc1qar0srrr7xfkvy5l643lydnw9re59gtzzwf5mdq", value: 49_000 }],
            },
          ]
        }
        return {
          address: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
          chain_stats: {
            funded_txo_sum: 50_000,
            spent_txo_sum: 0,
            funded_txo_count: 1,
            spent_txo_count: 0,
          },
        }
      },
    })),
  )
}

function watchRow(): WalletWatch {
  return {
    id: "w1",
    label: "Wallet",
    role: "wallet",
    kind: "address",
    descriptor: "bc1qw508d6qejxtdg4y5r3zarvary0c5xw7kv8f3t4",
    confirmedSats: 50_000,
    updatedAt: "2026-01-01T00:00:00.000Z",
  }
}

describe("RunwayAddressWatch mark-as-spending integration", () => {
  beforeEach(() => {
    esploraMock()
    clearAllWalletWatches()
    clearAllChainActivityPurposes()
    writeWalletWatches("user-1", [watchRow()])
    resolveAddTransaction = undefined
  })

  afterEach(() => {
    cleanup()
    clearAllWalletWatches()
    clearAllChainActivityPurposes()
    vi.unstubAllGlobals()
  })

  it("does not recreate localStorage purposes after logout during an in-flight save", async () => {
    render(<RunwayAddressWatch />)

    const markButton = await screen.findByRole("button", { name: "This was spending" })
    fireEvent.click(markButton)

    await act(async () => {
      clearAllChainActivityPurposes()
    })
    expect(getChainActivityPurposeSnapshot("user-1")).toEqual({})

    await act(async () => {
      resolveAddTransaction?.(true)
    })

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: "Saving…" })).not.toBeInTheDocument()
    })

    expect(getChainActivityPurposeSnapshot("user-1")).toEqual({})
    expect(window.localStorage.getItem(chainActivityPurposeStorageKey("user-1"))).toBeNull()
  })
})