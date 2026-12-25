import { createHash, randomBytes } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { wrapCosignerShare } from "@/lib/wallet/server/encryption"
import { openCosignerShare, armSpendPassphrase } from "@/lib/wallet/server/spend-passphrase"
import {
  deriveSpendPassphraseKey,
  openSealedShare,
  sealShare,
  sealShareLegacyV2WithKey,
  sealShareWithKey,
  SEALED_SHARE_VERSION_AAD,
  SEALED_SHARE_VERSION_LEGACY,
  spendPassphraseDigest,
} from "@/lib/wallet/spend-passphrase"
import { wrapDeviceShare } from "@/lib/wallet/client-custody"
import { openWrappedShare } from "@/lib/wallet/backup-passkey"

const mocks = vi.hoisted(() => ({
  findWallet: vi.fn(), findGrant: vi.fn(), updateShare: vi.fn(), consume: vi.fn(), tx: vi.fn(),
  findCosigner: vi.fn(), updateCosigner: vi.fn(),
}))
vi.mock("@/lib/db", () => ({ prisma: {
  walletAccount: { findFirst: mocks.findWallet },
  walletCosigner: { findFirst: mocks.findCosigner, updateMany: mocks.updateCosigner },
  walletGrant: { findFirst: mocks.findGrant },
  $transaction: mocks.tx,
} }))
vi.mock("@/lib/wallet/server/passphrase-guard", () => ({
  assertPassphraseAttemptsAllowed: vi.fn(),
  recordPassphraseFailure: vi.fn(),
  recordPassphraseSuccess: vi.fn(),
}))

const origin = "http://localhost:3001"
const walletId = "2f3e8f0a-2d7d-4b52-9a49-4a6d2f8f0c11"
const grantId = "b8b699c4-161d-43cf-b414-581b92632bb4"
const passphrase = "correct horse battery staple"
const context = {
  accountId: "owner", walletId, network: "signet" as const, shareFormat: "frost-secp256k1-tr-v3" as const,
  groupPublicKeyHex: "aa".repeat(32), publicPackageHex: "bb".repeat(32),
  policy: { threshold: 2 as const, participants: 3 as const },
  derivationContext: "legacy-fixture", participantId: "1" as const, role: "A" as const,
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("WALLET_WEBAUTHN_RP_ID", "localhost")
  vi.stubEnv("WALLET_WEBAUTHN_ORIGINS", origin)
  vi.stubEnv("WALLET_COSIGNER_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"))
  mocks.consume.mockResolvedValue({ count: 1 })
  mocks.updateShare.mockResolvedValue({ count: 1 })
  mocks.updateCosigner.mockResolvedValue({ count: 1 })
  mocks.findGrant.mockResolvedValue({ id: grantId })
  mocks.findCosigner.mockResolvedValue({ passphraseLockedUntil: null, passphraseFailCount: 0, passphraseWindowStart: null })
  mocks.tx.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) => fn({
    walletGrant: { updateMany: mocks.consume },
    walletCosigner: { updateMany: mocks.updateCosigner },
  }))
})
afterEach(() => vi.unstubAllEnvs())

async function legacyInnerSeal(share: Uint8Array): Promise<Uint8Array> {
  const salt = randomBytes(16)
  const key = await deriveSpendPassphraseKey(passphrase, salt)
  try {
    return await sealShareLegacyV2WithKey(share, salt, key)
  } finally {
    key.fill(0)
  }
}

describe("legacy v2 sealed shares without AAD", () => {
  it("opens persisted legacy v2 server shares for co-signing", async () => {
    const share = randomBytes(64)
    const inner = await legacyInnerSeal(share)
    expect(inner[0]).toBe(SEALED_SHARE_VERSION_LEGACY)
    const publicPackage = Buffer.from("cc".repeat(32), "hex")
    const publicPackageHash = createHash("sha256").update(publicPackage).digest("hex")
    const encryptedShare = wrapCosignerShare(inner, {
      userId: "owner", walletId, network: "signet", publicPackageHash, purpose: "share",
    })
    mocks.findWallet.mockResolvedValue({
      id: walletId, userId: "owner", network: "signet", publicPackage,
      cosigner: { encryptedShare, encryptionVersion: 2 },
    })
    const opened = await openCosignerShare(encryptedShare, {
      userId: "owner", walletId, network: "signet", publicPackageHash,
    }, 2, passphrase)
    expect(Buffer.from(opened).equals(share)).toBe(true)
    opened.fill(0)
  })

  it("migrates legacy v2 to v3 when re-arming the spending passphrase", async () => {
    const share = randomBytes(64)
    const inner = await legacyInnerSeal(share)
    const publicPackage = Buffer.from("dd".repeat(32), "hex")
    const publicPackageHash = createHash("sha256").update(publicPackage).digest("hex")
    const encryptedShare = wrapCosignerShare(inner, {
      userId: "owner", walletId, network: "signet", publicPackageHash, purpose: "share",
    })
    const salt = randomBytes(16)
    const digest = await spendPassphraseDigest("new passphrase longer", salt)
    mocks.findWallet.mockResolvedValue({
      id: walletId, userId: "owner", network: "signet", status: "ready", publicPackage,
      cosigner: { encryptedShare, encryptionVersion: 2 },
    })
    await armSpendPassphrase("owner", walletId, origin, {
      grantId,
      passphrase: "new passphrase longer",
      saltHex: salt.toString("hex"),
      currentPassphrase: passphrase,
    })
    const saved = mocks.updateCosigner.mock.calls[0][0].data.encryptedShare as Buffer
    expect(saved).toBeInstanceOf(Buffer)
    const innerNext = (await import("@/lib/wallet/server/encryption")).unwrapCosignerShare(saved, {
      userId: "owner", walletId, network: "signet", publicPackageHash, purpose: "share",
    })
    expect(innerNext[0]).toBe(SEALED_SHARE_VERSION_AAD)
    expect(Buffer.from(await openSealedShare(innerNext, "new passphrase longer")).equals(share)).toBe(true)
    innerNext.fill(0)
    expect(mocks.findGrant).toHaveBeenCalledWith({ where: expect.objectContaining({ digest }) })
  })

  it("opens passphrase-sealed legacy device shares for backup unwrap", async () => {
    const share = randomBytes(64)
    const inner = await legacyInnerSeal(share)
    const envelope = await wrapDeviceShare({
      share: inner, context, credentialId: "cred", prfOutput: Buffer.alloc(32, 4), passphraseSealed: true,
    })
    const opened = await openWrappedShare({
      envelope, credentialId: "cred", prfOutput: Buffer.alloc(32, 4), passphrase,
    })
    expect(Buffer.from(opened).equals(share)).toBe(true)
    opened.fill(0)
  })

  it("writes version 3 for newly sealed shares", async () => {
    const share = randomBytes(32)
    const salt = randomBytes(16)
    const sealed = await sealShare(share, passphrase, salt)
    expect(sealed[0]).toBe(SEALED_SHARE_VERSION_AAD)
    expect(Buffer.from(await openSealedShare(sealed, passphrase)).equals(share)).toBe(true)
    const key = await deriveSpendPassphraseKey(passphrase, salt)
    try {
      const migrated = await sealShareWithKey(share, salt, key)
      expect(migrated[0]).toBe(SEALED_SHARE_VERSION_AAD)
    } finally {
      key.fill(0)
    }
  })
})