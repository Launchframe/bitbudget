import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import {
  clearPrivacyKeyCache,
  getValidCachedPrivacyKeyHex,
  hasPotentialPrivacyKeyCache,
  setCachedPrivacyKeyHex,
} from "@/lib/privacy-key-storage"

const K_KEY = "bitbudget-privacy-key"
const K_USER = "bitbudget-privacy-user"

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

describe("privacy key storage policy", () => {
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
    vi.restoreAllMocks()
    clearPrivacyKeyCache()
  })

  it("returns a cached key from sessionStorage for the matching user", () => {
    setCachedPrivacyKeyHex("user-1", "abc123")

    expect(getValidCachedPrivacyKeyHex("user-1")).toBe("abc123")
    expect(hasPotentialPrivacyKeyCache()).toBe(true)
    expect(localStorage.getItem(K_KEY)).toBeNull()
  })

  it("clears the cached key when the stored userId does not match", () => {
    setCachedPrivacyKeyHex("user-1", "abc123")

    expect(getValidCachedPrivacyKeyHex("user-2")).toBeNull()
    expect(sessionStorage.getItem(K_KEY)).toBeNull()
    expect(hasPotentialPrivacyKeyCache()).toBe(false)
  })

  it("hasPotentialPrivacyKeyCache is false when storages are empty", () => {
    expect(hasPotentialPrivacyKeyCache()).toBe(false)
  })

  it("clearPrivacyKeyCache removes entries from session storage", () => {
    sessionStorage.setItem(K_KEY, "a")
    sessionStorage.setItem(K_USER, "u")

    clearPrivacyKeyCache()

    expect(sessionStorage.getItem(K_KEY)).toBeNull()
  })
})