// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from "vitest"
import { encryptField } from "@/lib/crypto"
import { Prisma } from "@prisma/client"
import { readWatchBundle, writeWatchBundle } from "@/lib/wallet/server/watch-bundle"
import { packWatchBundle, watchBundleCiphertextSchema } from "@/lib/wallet/watch-bundle"
import { loadLedgerSettings, saveLedgerSettings, syncLedgerSettings, WatchBundleConflictError } from "@/lib/wallet/ledger-settings"

const mocks = vi.hoisted(() => ({
  findWallet: vi.fn(),
  findBundle: vi.fn(),
  create: vi.fn(),
  updateMany: vi.fn(),
  request: vi.fn(),
}))
vi.mock("@/lib/db", () => ({ prisma: {
  walletAccount: { findFirst: mocks.findWallet },
  walletWatchBundle: { findUnique: mocks.findBundle, create: mocks.create, updateMany: mocks.updateMany },
} }))
vi.mock("@/lib/wallet/client-http", () => ({
  walletRequest: mocks.request,
  WalletClientError: class WalletClientError extends Error {
    code: string
    constructor(code: string) { super(code); this.code = code; this.name = "WalletClientError" }
  },
}))

const userId = "owner"
const walletId = "2f3e8f0a-2d7d-4b52-9a49-4a6d2f8f0c11"

beforeEach(() => {
  vi.resetAllMocks()
  window.localStorage.clear()
  mocks.findWallet.mockResolvedValue({ id: walletId })
  mocks.findBundle.mockResolvedValue(null)
  mocks.create.mockResolvedValue({})
  mocks.updateMany.mockResolvedValue({ count: 1 })
})

describe("watch bundle ciphertext", () => {
  it("packs routing fields and leaves the device sync time out", () => {
    const packed = packWatchBundle({
      defaultEnvelopeId: "env-groceries", receiveMode: "envelope", explorerBaseUrl: "https://mempool.space/signet", gapLimit: 20,
    })
    expect(packed).not.toContain("lastSyncAt")
    expect(JSON.parse(packed).settings.defaultEnvelopeId).toBe("env-groceries")
    expect(watchBundleCiphertextSchema.safeParse("abcd").success).toBe(false)
  })
})

describe("watch bundle compare-and-swap", () => {
  it("creates revision 1 from an empty bundle and refuses a stale write without replacing it", async () => {
    expect(await readWatchBundle(userId, walletId)).toEqual({ revision: 0, ciphertext: null, conflict: false })
    const created = await writeWatchBundle(userId, walletId, "aa".repeat(12) + ":" + "bb".repeat(32), 0)
    expect(created).toMatchObject({ revision: 1, conflict: false })
    expect(mocks.create).toHaveBeenCalledTimes(1)

    mocks.findBundle.mockResolvedValue({ walletId, userId, revision: 1, ciphertext: Buffer.from("cc".repeat(12) + ":" + "dd".repeat(32), "utf8") })
    const raced = await writeWatchBundle(userId, walletId, "ee".repeat(12) + ":" + "ff".repeat(32), 0)
    expect(raced.conflict).toBe(true)
    expect(raced.revision).toBe(1)
    expect(mocks.updateMany).not.toHaveBeenCalled()
    expect(mocks.create).toHaveBeenCalledTimes(1)
  })

  it("turns a unique-constraint race into a conflict instead of an overwrite", async () => {
    mocks.create.mockRejectedValue(new Prisma.PrismaClientKnownRequestError("unique", { code: "P2002", clientVersion: "test" }))
    mocks.findBundle
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ walletId, userId, revision: 1, ciphertext: Buffer.from("aa".repeat(12) + ":" + "bb".repeat(40), "utf8") })
    const raced = await writeWatchBundle(userId, walletId, "aa".repeat(12) + ":" + "cc".repeat(40), 0)
    expect(raced).toMatchObject({ conflict: true, revision: 1 })
  })

  it("hides another account's wallet", async () => {
    mocks.findWallet.mockResolvedValue(null)
    await expect(readWatchBundle(userId, walletId)).rejects.toMatchObject({ status: 404, code: "wallet-not-found" })
  })
})

describe("ledger settings sync", () => {
  it("pushes a local choice and then adopts a newer account copy without dropping this device's sync time", async () => {
    const key = crypto.getRandomValues(new Uint8Array(32))
    await saveLedgerSettings(userId, key, walletId, "signet", { defaultEnvelopeId: "env-groceries", receiveMode: "envelope", lastSyncAt: "2026-12-12T00:00:00.000Z" })
    mocks.request.mockImplementationOnce(async () => ({ revision: 0, ciphertext: null, conflict: false }))
    mocks.request.mockImplementationOnce(async (_path: string, body: { ciphertext: string }) => ({ revision: 1, ciphertext: body.ciphertext, conflict: false }))
    const pushed = await syncLedgerSettings(userId, key, walletId, "signet", "save")
    expect(pushed.defaultEnvelopeId).toBe("env-groceries")
    expect(pushed.lastSyncAt).toBe("2026-12-12T00:00:00.000Z")
    const post = mocks.request.mock.calls[1]?.[1] as { ciphertext: string; expectedRevision: number }
    expect(post.expectedRevision).toBe(0)
    expect(post.ciphertext).not.toContain("env-groceries")
    expect(post.ciphertext).not.toContain("lastSyncAt")

    const remote = await encryptField(packWatchBundle({
      defaultEnvelopeId: "env-rent", receiveMode: "savings", explorerBaseUrl: "https://mempool.space/signet", gapLimit: 20,
    }), key)
    mocks.request.mockResolvedValueOnce({ revision: 4, ciphertext: remote, conflict: false })
    const adopted = await syncLedgerSettings(userId, key, walletId, "signet", "open")
    expect(adopted.defaultEnvelopeId).toBe("env-rent")
    expect(adopted.receiveMode).toBe("savings")
    expect(adopted.lastSyncAt).toBe("2026-12-12T00:00:00.000Z")
    expect((await loadLedgerSettings(userId, key, walletId, "signet")).defaultEnvelopeId).toBe("env-rent")
  })

  it("keeps the account copy when a save loses the race, and tells the user to review it", async () => {
    const key = crypto.getRandomValues(new Uint8Array(32))
    await saveLedgerSettings(userId, key, walletId, "signet", { defaultEnvelopeId: "env-groceries" })
    const remote = await encryptField(packWatchBundle({
      defaultEnvelopeId: "env-rent", receiveMode: "savings", explorerBaseUrl: "https://mempool.space/signet", gapLimit: 20,
    }), key)
    mocks.request
      .mockResolvedValueOnce({ revision: 0, ciphertext: null, conflict: false })
      .mockResolvedValueOnce({ revision: 2, ciphertext: remote, conflict: true })
    await expect(syncLedgerSettings(userId, key, walletId, "signet", "save")).rejects.toBeInstanceOf(WatchBundleConflictError)
    expect((await loadLedgerSettings(userId, key, walletId, "signet")).defaultEnvelopeId).toBe("env-rent")
  })

  it("opens from this device when the account copy cannot be reached", async () => {
    const key = crypto.getRandomValues(new Uint8Array(32))
    await saveLedgerSettings(userId, key, walletId, "signet", { defaultEnvelopeId: "env-groceries" })
    mocks.request.mockRejectedValue(new Error("offline"))
    expect((await syncLedgerSettings(userId, key, walletId, "signet", "open")).defaultEnvelopeId).toBe("env-groceries")
    await expect(syncLedgerSettings(userId, key, walletId, "signet", "save")).rejects.toThrow(/saved on this device/)
  })
})
