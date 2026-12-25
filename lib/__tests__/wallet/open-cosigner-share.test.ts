import { randomBytes } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { openCosignerShare } from "@/lib/wallet/server/spend-passphrase"
import { sealShare } from "@/lib/wallet/spend-passphrase"
import { wrapCosignerShare } from "@/lib/wallet/server/encryption"
import { WalletError } from "@/lib/wallet/server/config"

const guard = vi.hoisted(() => ({
  assertAllowed: vi.fn(),
  recordFailure: vi.fn(),
  recordSuccess: vi.fn(),
}))

const prismaMock = vi.hoisted(() => ({
  transaction: vi.fn(async (fn: (tx: { walletCosigner: { updateMany: ReturnType<typeof vi.fn> } }) => Promise<unknown>) => fn({
    walletCosigner: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  })),
}))

vi.mock("@/lib/wallet/server/passphrase-guard", () => ({
  assertPassphraseAttemptsAllowed: guard.assertAllowed,
  recordPassphraseFailure: guard.recordFailure,
  recordPassphraseSuccess: guard.recordSuccess,
}))

vi.mock("@/lib/db", () => ({ prisma: { $transaction: prismaMock.transaction } }))

const binding = {
  userId: "owner",
  walletId: "2f3e8f0a-2d7d-4b52-9a49-4a6d2f8f0c11",
  network: "signet",
  publicPackageHash: "a".repeat(64),
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("WALLET_COSIGNER_ENCRYPTION_KEY", Buffer.alloc(32, 9).toString("base64"))
  guard.assertAllowed.mockResolvedValue(undefined)
  guard.recordFailure.mockResolvedValue(undefined)
})

afterEach(() => vi.unstubAllEnvs())

describe("openCosignerShare integration", () => {
  it("unwraps and opens a sealed share after the guard allows the attempt", async () => {
    const share = randomBytes(48)
    const sealed = await sealShare(share, "correct horse", randomBytes(16))
    const envelope = wrapCosignerShare(sealed, { ...binding, purpose: "share" })
    const opened = await openCosignerShare(envelope, binding, 2, "correct horse")
    expect(Buffer.from(opened).equals(share)).toBe(true)
    expect(guard.assertAllowed).toHaveBeenCalledWith(binding.userId, binding.walletId)
    expect(guard.recordSuccess).toHaveBeenCalled()
    opened.fill(0)
    share.fill(0)
  })

  it("records a failure and surfaces passphrase rejection before co-signer work continues", async () => {
    const sealed = await sealShare(randomBytes(48), "correct horse", randomBytes(16))
    const envelope = wrapCosignerShare(sealed, { ...binding, purpose: "share" })
    await expect(openCosignerShare(envelope, binding, 2, "wrong horse")).rejects.toMatchObject({
      status: 403,
      code: "passphrase-rejected",
    } satisfies Partial<WalletError>)
    expect(guard.recordFailure).toHaveBeenCalledWith(binding.userId, binding.walletId)
  })

  it("propagates lockout metadata without attempting passphrase work", async () => {
    const locked = new WalletError(429, "passphrase-locked", {
      lockedUntil: "2026-06-01T12:30:00.000Z",
      retryAfterSeconds: 10,
    })
    guard.assertAllowed.mockRejectedValue(locked)
    const envelope = wrapCosignerShare(Buffer.alloc(40), { ...binding, purpose: "share" })
    await expect(openCosignerShare(envelope, binding, 2, "any")).rejects.toBe(locked)
    expect(guard.recordFailure).not.toHaveBeenCalled()
  })
})