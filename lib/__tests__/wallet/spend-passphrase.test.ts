import { randomBytes } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { openSealedShare, sealShare, spendPassphraseDigest } from "@/lib/wallet/spend-passphrase"
import { armSpendPassphrase } from "@/lib/wallet/server/spend-passphrase"
import { wrapCosignerShare } from "@/lib/wallet/server/encryption"

const mocks = vi.hoisted(() => ({ findWallet: vi.fn(), findGrant: vi.fn(), updateShare: vi.fn(), consume: vi.fn() }))
vi.mock("@/lib/db", () => ({ prisma: {
  walletAccount: { findFirst: mocks.findWallet },
  walletGrant: { findFirst: mocks.findGrant },
  $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
    walletGrant: { updateMany: mocks.consume },
    walletCosigner: { updateMany: mocks.updateShare },
  }),
} }))

const origin = "http://localhost:3001"
const walletId = "2f3e8f0a-2d7d-4b52-9a49-4a6d2f8f0c11"
const grantId = "b8b699c4-161d-43cf-b414-581b92632bb4"

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("WALLET_WEBAUTHN_RP_ID", "localhost")
  vi.stubEnv("WALLET_WEBAUTHN_ORIGINS", origin)
  vi.stubEnv("WALLET_COSIGNER_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"))
  mocks.consume.mockResolvedValue({ count: 1 })
  mocks.updateShare.mockResolvedValue({ count: 1 })
  mocks.findGrant.mockResolvedValue({ id: grantId })
})
afterEach(() => vi.unstubAllEnvs())

describe("spending passphrase seal", () => {
  it("round-trips a share and rejects a different passphrase", async () => {
    const share = randomBytes(64)
    const salt = randomBytes(16)
    const sealed = await sealShare(share, "correct horse", salt)
    expect(sealed[0]).toBe(2)
    expect(Buffer.from(await openSealedShare(sealed, "correct horse")).equals(share)).toBe(true)
    await expect(openSealedShare(sealed, "wrong horse")).rejects.toThrow("passphrase-rejected")
    const salt2 = randomBytes(16)
    expect(await spendPassphraseDigest("correct horse", salt)).not.toBe(await spendPassphraseDigest("wrong horse", salt))
    expect(await spendPassphraseDigest("correct horse", salt)).not.toBe(await spendPassphraseDigest("correct horse", salt2))
  })
})

describe("arm spending passphrase", () => {
  it("re-wraps a version 1 share and consumes the grant bound to that passphrase", async () => {
    const publicPackage = Buffer.from("aabbcc", "hex")
    const { createHash } = await import("node:crypto")
    const publicPackageHash = createHash("sha256").update(publicPackage).digest("hex")
    const encryptedShare = wrapCosignerShare(randomBytes(64), { userId: "owner", walletId, network: "signet", publicPackageHash, purpose: "share" })
    mocks.findWallet.mockResolvedValue({
      id: walletId, userId: "owner", network: "signet", status: "ready", publicPackage, cosigner: { encryptedShare, encryptionVersion: 1 },
    })
    const salt = randomBytes(16)
    const digest = await spendPassphraseDigest("correct horse", salt)
    await expect(armSpendPassphrase("owner", walletId, origin, {
      grantId, passphrase: "correct horse", saltHex: salt.toString("hex"),
    })).resolves.toEqual({ armed: true })
    expect(mocks.findGrant).toHaveBeenCalledWith({ where: expect.objectContaining({ operation: "arm-passphrase", digest, lineage: null }) })
    expect(mocks.updateShare).toHaveBeenCalledWith({
      where: { walletId, encryptionVersion: 1, encryptedShare: expect.anything() },
      data: expect.objectContaining({ encryptionVersion: 2 }),
    })
    expect(mocks.consume).toHaveBeenCalled()
  })

  it("does not touch the share when the passkey grant is for a different passphrase", async () => {
    mocks.findGrant.mockResolvedValue(null)
    mocks.findWallet.mockResolvedValue({
      id: walletId, network: "signet", status: "ready", publicPackage: Buffer.from("aa", "hex"),
      cosigner: { encryptedShare: Buffer.alloc(40), encryptionVersion: 1 },
    })
    const salt = randomBytes(16)
    await expect(armSpendPassphrase("owner", walletId, origin, {
      grantId, passphrase: "correct horse", saltHex: salt.toString("hex"),
    })).rejects.toMatchObject({ code: "grant-rejected" })
    expect(mocks.updateShare).not.toHaveBeenCalled()
  })
})
