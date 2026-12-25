/**
 * Client-side privacy key material after unlock.
 *
 * The raw key hex is kept in memory for the current tab session and mirrored in
 * sessionStorage (cleared when the browser session ends). We do not persist the
 * raw key in localStorage.
 */

export const PRIVACY_KEY_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000

const K_KEY = "bitbudget-privacy-key"
const K_USER = "bitbudget-privacy-user"
const K_EXPIRES = "bitbudget-privacy-unlock-expires"
const memoryByUser = new Map<string, string>()

function storageSet(
  storage: Storage,
  userId: string,
  hexKey: string,
): void {
  storage.setItem(K_KEY, hexKey)
  storage.setItem(K_USER, userId)
  storage.removeItem(K_EXPIRES)
}

function storageClear(storage: Storage): void {
  storage.removeItem(K_KEY)
  storage.removeItem(K_USER)
  storage.removeItem(K_EXPIRES)
}

function clearLegacyLocalStorage(): void {
  if (typeof window === "undefined") return
  try {
    storageClear(localStorage)
  } catch {
    /* ignore */
  }
}

/**
 * True when session storage has key+user rows (may still be for another user).
 */
export function hasPotentialPrivacyKeyCache(): boolean {
  if (typeof window === "undefined") return false
  if (memoryByUser.size > 0) return true
  try {
    const hex = sessionStorage.getItem(K_KEY)
    const user = sessionStorage.getItem(K_USER)
    return Boolean(hex && user)
  } catch {
    return false
  }
}

/**
 * Returns the cached key hex if it exists for this user (memory or sessionStorage).
 * Clears any legacy localStorage privacy key rows on read.
 */
export function getValidCachedPrivacyKeyHex(expectedUserId: string): string | null {
  if (typeof window === "undefined") return null

  const fromMem = memoryByUser.get(expectedUserId)
  if (fromMem) return fromMem

  try {
    const legacyHex = localStorage.getItem(K_KEY)
    const legacyUser = localStorage.getItem(K_USER)
    if (legacyHex || legacyUser) {
      storageClear(localStorage)
    }
    void legacyHex
    void legacyUser

    const hex = sessionStorage.getItem(K_KEY)
    const user = sessionStorage.getItem(K_USER)
    if (hex && user === expectedUserId) {
      memoryByUser.set(expectedUserId, hex)
      return hex
    }
    if (hex && user && user !== expectedUserId) {
      storageClear(sessionStorage)
      memoryByUser.clear()
    }
  } catch {
    return null
  }

  return null
}

/** Persist key for this browser session only (memory + sessionStorage). */
export function setCachedPrivacyKeyHex(userId: string, hexKey: string): void {
  if (typeof window === "undefined") return
  clearLegacyLocalStorage()
  memoryByUser.set(userId, hexKey)
  try {
    storageSet(sessionStorage, userId, hexKey)
  } catch {
    /* private mode / blocked */
  }
}

/** Clear cached key from memory and session storage (logout, user switch). */
export function clearPrivacyKeyCache(): void {
  memoryByUser.clear()
  if (typeof window === "undefined") return
  clearLegacyLocalStorage()
  try {
    storageClear(sessionStorage)
  } catch {
    /* ignore */
  }
}