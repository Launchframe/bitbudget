import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  clearPrivacyKeyCache,
  getValidCachedPrivacyKeyHex,
  setCachedPrivacyKeyHex,
} from "@/lib/privacy-key-storage"

const K_KEY = "bitbudget-privacy-key"

function createMemoryStorage(): Storage {
  const store: Record<string, string> = {}
  return {
    get length() {
      return Object.keys(store).length
    },
    clear: () => {
      for (const k of Object.keys(store)) delete store[k]
    },
    getItem: (k: string) => (k in store ? store[k]! : null),
    setItem: (k: string, v: string) => {
      store[k] = v
    },
    removeItem: (k: string) => {
      delete store[k]
    },
    key: (i: number) => Object.keys(store)[i] ?? null,
  }
}

describe("privacy key storage (session-scoped)", () => {
  beforeEach(() => {
    clearPrivacyKeyCache()
    const ls = createMemoryStorage()
    const ss = createMemoryStorage()
    vi.stubGlobal("localStorage", ls)
    vi.stubGlobal("sessionStorage", ss)
    vi.stubGlobal("window", { localStorage: ls, sessionStorage: ss } as Window & typeof globalThis)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    clearPrivacyKeyCache()
  })

  it("does not store the raw key in localStorage", () => {
    setCachedPrivacyKeyHex("user-1", "deadbeef")
    expect(localStorage.getItem(K_KEY)).toBeNull()
    expect(sessionStorage.getItem(K_KEY)).toBe("deadbeef")
    expect(getValidCachedPrivacyKeyHex("user-1")).toBe("deadbeef")
  })

  it("clears legacy localStorage rows on read", () => {
    localStorage.setItem(K_KEY, "legacy")
    localStorage.setItem("bitbudget-privacy-user", "user-1")
    expect(getValidCachedPrivacyKeyHex("user-1")).toBeNull()
    expect(localStorage.getItem(K_KEY)).toBeNull()
  })
})