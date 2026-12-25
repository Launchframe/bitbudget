// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  beginChainActivityPurposeWrite,
  chainActivityPurposeStorageKey,
  clearAllChainActivityPurposes,
  completeChainActivityPurposeWrite,
  getChainActivityPurposeSnapshot,
} from "@/lib/chain-activity-purpose-store"

const TX_A = "a".repeat(64)
const TX_B = "b".repeat(64)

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
  return storage
}

describe("chain activity purpose store — logout write guard", () => {
  beforeEach(() => {
    installMemoryStorage()
    clearAllChainActivityPurposes()
  })

  afterEach(() => {
    clearAllChainActivityPurposes()
    vi.unstubAllGlobals()
  })

  it("allows a write when the guard generation still matches", () => {
    const guard = beginChainActivityPurposeWrite()
    completeChainActivityPurposeWrite("user-1", TX_A, { purpose: "spend" }, guard)
    expect(purposeFor("user-1", TX_A)).toBe("spend")
  })

  it("rejects a late write after logout cleared purposes", () => {
    const guard = beginChainActivityPurposeWrite()
    clearAllChainActivityPurposes()
    completeChainActivityPurposeWrite("user-1", TX_B, { purpose: "spend" }, guard)
    expect(getChainActivityPurposeSnapshot("user-1")).toEqual({})
    expect(window.localStorage.getItem(chainActivityPurposeStorageKey("user-1"))).toBeNull()
  })
})

describe("chain activity purpose — in-flight spending integration", () => {
  beforeEach(() => {
    installMemoryStorage()
    clearAllChainActivityPurposes()
  })

  afterEach(() => {
    clearAllChainActivityPurposes()
    vi.unstubAllGlobals()
  })

  it("simulates post-logout completion of an in-flight mark-as-spending request", async () => {
    const guard = beginChainActivityPurposeWrite()
    let resolveTxn!: (ok: boolean) => void
    const txnDone = new Promise<boolean>((resolve) => {
      resolveTxn = resolve
    })

    clearAllChainActivityPurposes()
    resolveTxn(true)
    await txnDone

    completeChainActivityPurposeWrite("user-1", TX_B, { purpose: "spend" }, guard)
    expect(getChainActivityPurposeSnapshot("user-1")).toEqual({})
  })
})

function purposeFor(userId: string, txid: string) {
  return getChainActivityPurposeSnapshot(userId)[txid]?.purpose ?? "uncategorized"
}