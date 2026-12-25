import { createHash, randomBytes } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { unwrapCosignerShare, wrapCosignerShare } from "@/lib/wallet/server/encryption"
import { beginShareRepair, finishShareRepair, promoteRecoveredCosigner, sigmaShareRepair } from "@/lib/wallet/server/share-repair"

const db = vi.hoisted(() => ({
  findWallet: vi.fn(),
  updateCosigner: vi.fn(),
  core: vi.fn(),
  grant: vi.fn(),
}))
vi.mock("@/lib/db", () => ({ prisma: {
  walletAccount: { findFirst: db.findWallet },
  walletCosigner: { updateMany: db.updateCosigner },
  walletGrant: { findFirst: db.grant, updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  $transaction: async (fn: (tx: unknown) => Promise<unknown>) => fn({
    walletCosigner: { updateMany: db.updateCosigner },
    walletGrant: { updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
  }),
} }))
vi.mock("@/lib/wallet/server/mpc", () => ({ loadWalletMpc: db.core }))
vi.mock("@/lib/wallet/server/passphrase-guard", () => ({
  assertPassphraseAttemptsAllowed: vi.fn(),
  recordPassphraseFailure: vi.fn(),
}))

const origin = "http://localhost:3001"
const userId = "owner"
const walletId = "11111111-1111-4111-8111-111111111111"
const shareCGrantId = "22222222-2222-4222-8222-222222222222"
const output = Buffer.from("ab".repeat(32), "hex")
const publicPackage = Buffer.from("cd".repeat(32), "hex")
const publicPackageHash = createHash("sha256").update(publicPackage).digest("hex")

let storedHelperState: Uint8Array | null = null
class WasmRepairHelper {
  static restoreState(bytes: Uint8Array) {
    if (!storedHelperState || Buffer.compare(Buffer.from(storedHelperState), Buffer.from(bytes)) !== 0) {
      throw new Error("helper-state-mismatch")
    }
    return new WasmRepairHelper()
  }
  delta_for() { return new Uint8Array([1, 2]) }
  export_state() {
    storedHelperState = new Uint8Array([9, 9, 9])
    return storedHelperState
  }
  sigma() { return new Uint8Array([3, 4]) }
}
class WasmRefreshRound1 {
  package() { return new Uint8Array([5, 6]) }
  export_b_state() { return new Uint8Array([7, 8, 9]) }
  stored_package() { return new Uint8Array([9]) }
  advance() {
    return {
      take_message: () => new Uint8Array([10]),
      finish: () => ({
        export_secret_share: () => new Uint8Array([11, 12]),
        public_package: () => new Uint8Array([13, 14]),
        output_key: () => output,
      }),
    }
  }
  static restore_b_state() { return new WasmRefreshRound1() }
}

beforeEach(() => {
  storedHelperState = null
  vi.resetAllMocks()
  vi.stubEnv("WALLET_WEBAUTHN_RP_ID", "localhost")
  vi.stubEnv("WALLET_WEBAUTHN_ORIGINS", origin)
  vi.stubEnv("WALLET_COSIGNER_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"))
  db.core.mockResolvedValue({ WasmRepairHelper, WasmRefreshRound1 })
  db.updateCosigner.mockResolvedValue({ count: 1 })
  db.grant.mockResolvedValue({ id: shareCGrantId })
})
afterEach(() => vi.unstubAllEnvs())

function wallet(version: number, extra: Record<string, unknown> = {}) {
  const encryptedShare = wrapCosignerShare(new Uint8Array([1, 2, 3, 4]), {
    userId, walletId, network: "signet", purpose: "share",
    publicPackageHash,
  })
  return {
    id: walletId, userId, network: "signet", status: "ready", publicPackage, outputKey: output,
    cosigner: {
      encryptedShare, encryptionVersion: version, repairState: null, repairExpiresAt: null, pendingShare: null,
      repairShareCVerifiedAt: null, ...extra,
    },
  }
}

const repairInput = {
  shareCGrantId,
  deltaFromCHex: "0102",
  refreshFromAHex: "0304",
  refreshFromCHex: "0506",
}

describe("share repair", () => {
  it("stores refresh state without exposing sigma in the begin response", async () => {
    const current = wallet(1)
    db.findWallet.mockResolvedValue(current)
    const result = await beginShareRepair(userId, walletId, origin, repairInput)
    expect(result.deltaForCHex).toBe("0102")
    expect(result).not.toHaveProperty("sigmaBHex")
    const saved = db.updateCosigner.mock.calls[0][0]
    expect(saved.where.encryptedShare).toBe(current.cosigner.encryptedShare)
    expect(saved.data).not.toHaveProperty("encryptedShare")
    expect(saved.data.repairState).toBeInstanceOf(Buffer)
    expect(saved.data.repairHelperState).toBeInstanceOf(Buffer)
    expect(saved.data.repairShareCVerifiedAt).toBeInstanceOf(Date)
  })

  it("returns sigma only from the sigma endpoint using stored helper state", async () => {
    const helperState = wrapCosignerShare(new Uint8Array([9, 9, 9]), {
      userId, walletId, network: "signet", purpose: "repair-helper",
      publicPackageHash, repairGrantId: shareCGrantId,
    })
    storedHelperState = new Uint8Array([9, 9, 9])
    db.findWallet.mockResolvedValue(wallet(1, {
      repairHelperState: helperState,
      repairExpiresAt: new Date(Date.now() + 60_000),
    }))
    const result = await sigmaShareRepair(userId, walletId, origin, {
      shareCGrantId,
      deltaFromCHex: "0102",
    })
    expect(result.sigmaBHex).toBe("0304")
    const cleared = db.updateCosigner.mock.calls.find((call) => call[0].data?.repairHelperState === null)
    expect(cleared).toBeTruthy()
  })

  it("refuses a version 2 share when the spending passphrase is missing", async () => {
    db.findWallet.mockResolvedValue(wallet(2))
    await expect(beginShareRepair(userId, walletId, origin, repairInput)).rejects.toThrow("passphrase-required")
    expect(db.updateCosigner).not.toHaveBeenCalled()
  })

  it("stores the refreshed share aside and keeps the previous one for signing", async () => {
    const repairState = wrapCosignerShare(new Uint8Array([7, 8, 9]), {
      userId, walletId, network: "signet", purpose: "dkg-state",
      publicPackageHash,
    })
    const current = wallet(1, {
      repairState,
      repairExpiresAt: new Date(Date.now() + 60_000),
      repairShareCVerifiedAt: new Date(),
    })
    db.findWallet.mockResolvedValue(current)
    const result = await finishShareRepair(userId, walletId, origin, {
      shareCGrantId,
      round2FromAHex: "0a",
      round2FromCHex: "0b",
    })
    expect(result.refreshToAHex).toBe("0a")
    const saved = db.updateCosigner.mock.calls[0][0]
    expect(saved.where.encryptedShare).toBe(current.cosigner.encryptedShare)
    expect(saved.data).not.toHaveProperty("encryptedShare")
    expect(saved.data.pendingShare).toBeInstanceOf(Buffer)
    expect(saved.data.pendingPublicPackage).toEqual(Buffer.from([13, 14]))
    expect(saved.data.repairState).toBeNull()
    const opened = unwrapCosignerShare(new Uint8Array(saved.data.pendingShare), {
      userId, walletId, network: "signet", purpose: "share",
      publicPackageHash: createHash("sha256").update(saved.data.pendingPublicPackage).digest("hex"),
    })
    expect(Buffer.from(opened)).toEqual(Buffer.from([11, 12]))
  })

  it("promotes the pending share and its public package together", async () => {
    const pendingShare = randomBytes(8)
    const pendingPublicPackage = randomBytes(8)
    const currentPackage = randomBytes(8)
    const tx = {
      walletCosigner: {
        findFirst: vi.fn(async () => ({
          pendingShare,
          pendingPublicPackage,
          repairExpiresAt: new Date(Date.now() + 60_000),
          repairShareCVerifiedAt: new Date(),
        })),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
      walletAccount: {
        findFirst: vi.fn(async () => ({ publicPackage: currentPackage })),
        updateMany: vi.fn(async () => ({ count: 1 })),
      },
    }
    await promoteRecoveredCosigner(tx as never, walletId)
    expect(tx.walletCosigner.updateMany).toHaveBeenCalledWith({
      where: expect.objectContaining({ walletId, pendingShare }),
      data: expect.objectContaining({ encryptedShare: pendingShare, pendingShare: null, pendingPublicPackage: null, repairState: null }),
    })
    expect(tx.walletAccount.updateMany).toHaveBeenCalledWith({
      where: { id: walletId, publicPackage: currentPackage },
      data: { publicPackage: pendingPublicPackage },
    })
  })
})