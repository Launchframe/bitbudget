// @vitest-environment node
import { beforeAll, describe, expect, it, vi } from "vitest"
import { webcrypto } from "node:crypto"
import {
  encryptFieldAsymmetric,
  generateKeyPairFromSeed,
  generatePrivacyKey,
  looksLikeAsymmetricCiphertext,
} from "@/lib/crypto"
import {
  legacyPayeeAliasLookupKey,
  migrateLegacyPayeeAliasesOnUnlock,
  type PayeeAliasApiRow,
} from "@/lib/payee-alias-storage"

beforeAll(() => {
  if (!globalThis.crypto) {
    globalThis.crypto = webcrypto as unknown as Crypto
  }
})

function migrationDeps() {
  const privacyKey = generatePrivacyKey()
  const { publicKey, secretKey } = generateKeyPairFromSeed(privacyKey)
  return {
    privacyKey,
    secretKey,
    deps: {
      encryptForStorage: async (plaintext: string) =>
        encryptFieldAsymmetric(plaintext, publicKey),
      withPrivacyKey: async <T,>(fn: (key: Uint8Array) => T | Promise<T>) => fn(privacyKey),
    },
  }
}

describe("migrateLegacyPayeeAliasesOnUnlock", () => {
  const legacyId = "legacy_row_1"
  const legacyRows: PayeeAliasApiRow[] = [
    {
      id: legacyId,
      sourceLookupKey: legacyPayeeAliasLookupKey("target t-1234"),
      sourceNormalized: "target t-1234",
      canonicalPayee: "Target",
    },
  ]

  it("re-saves legacy leg: rows encrypted and deletes them by id", async () => {
    const { deps } = migrationDeps()
    const deleteCalls: string[] = []
    let postCount = 0

    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
      const href = String(url)
      if (href.endsWith("/api/payee-aliases") && init?.method === "POST") {
        postCount += 1
        const body = JSON.parse(String(init.body)) as Record<string, unknown>
        expect(looksLikeAsymmetricCiphertext(String(body.canonicalPayee))).toBe(true)
        return Promise.resolve({
          ok: true,
          status: 201,
          json: async () => body,
        }) as ReturnType<typeof fetch>
      }
      if (init?.method === "DELETE") {
        deleteCalls.push(href)
        return Promise.resolve({ ok: true, json: async () => ({ ok: true }) }) as ReturnType<
          typeof fetch
        >
      }
      if (href.endsWith("/api/payee-aliases")) {
        return Promise.resolve({
          ok: true,
          json: async () => legacyRows,
        }) as ReturnType<typeof fetch>
      }
      return Promise.resolve({ ok: false }) as ReturnType<typeof fetch>
    })

    try {
      await migrateLegacyPayeeAliasesOnUnlock(deps)
      expect(postCount).toBe(1)
      expect(deleteCalls.some((u) => u.includes(encodeURIComponent(legacyId)))).toBe(true)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it("does not delete legacy row when encrypted upsert fails", async () => {
    const { deps } = migrationDeps()
    const deleteCalls: string[] = []

    vi.stubGlobal("fetch", (url: RequestInfo | URL, init?: RequestInit) => {
      const href = String(url)
      if (href.endsWith("/api/payee-aliases") && init?.method === "POST") {
        return Promise.resolve({
          ok: false,
          status: 400,
          json: async () => ({ error: "bad" }),
        }) as ReturnType<typeof fetch>
      }
      if (init?.method === "DELETE") {
        deleteCalls.push(href)
        return Promise.resolve({ ok: true, json: async () => ({ ok: true }) }) as ReturnType<
          typeof fetch
        >
      }
      if (href.endsWith("/api/payee-aliases")) {
        return Promise.resolve({
          ok: true,
          json: async () => legacyRows,
        }) as ReturnType<typeof fetch>
      }
      return Promise.resolve({ ok: false }) as ReturnType<typeof fetch>
    })

    try {
      await migrateLegacyPayeeAliasesOnUnlock(deps)
      expect(deleteCalls.some((u) => u.includes(encodeURIComponent(legacyId)))).toBe(false)
    } finally {
      vi.unstubAllGlobals()
    }
  })
})