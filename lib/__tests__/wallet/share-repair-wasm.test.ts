import { createHash } from "node:crypto"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { unwrapCosignerShare, wrapCosignerShare } from "@/lib/wallet/server/encryption"
import { loadWalletMpc } from "@/lib/wallet/server/mpc"
import { beginShareRepair, sigmaShareRepair } from "@/lib/wallet/server/share-repair"

const db = vi.hoisted(() => ({
  findWallet: vi.fn(),
  updateCosigner: vi.fn(),
  grant: vi.fn(),
}))
vi.mock("@/lib/db", () => ({ prisma: {
  walletAccount: { findFirst: db.findWallet },
  walletCosigner: { updateMany: db.updateCosigner },
  walletGrant: { findFirst: db.grant, updateMany: vi.fn().mockResolvedValue({ count: 1 }) },
} }))
vi.mock("@/lib/wallet/server/passphrase-guard", () => ({
  assertPassphraseAttemptsAllowed: vi.fn(),
  recordPassphraseFailure: vi.fn(),
}))

const origin = "http://localhost:3001"
const userId = "owner"
const walletId = "11111111-1111-4111-8111-111111111111"
const shareCGrantId = "22222222-2222-4222-8222-222222222222"

async function dkgShares() {
  const core = await loadWalletMpc()
  const ids = [1, 2, 3]
  const first = ids.map((id) => new core.WasmDkgRound1(id))
  const broadcasts = first.map((state) => state.broadcast())
  const second = first.map((state, index) => {
    const peers = ids.filter((id) => id !== index + 1)
    return state.advance(peers[0], broadcasts[peers[0] - 1], peers[1], broadcasts[peers[1] - 1])
  })
  const messages = second.map((state, index) => new Map(ids.filter((id) => id !== index + 1).map((id) => [id, state.take_message(id)])))
  const shares = second.map((state, index) => {
    const peers = ids.filter((id) => id !== index + 1)
    return state.finish(peers[0], messages[peers[0] - 1].get(index + 1)!, peers[1], messages[peers[1] - 1].get(index + 1)!)
  })
  for (const map of messages) for (const bytes of map.values()) bytes.fill(0)
  return { core, shares }
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.stubEnv("WALLET_WEBAUTHN_RP_ID", "localhost")
  vi.stubEnv("WALLET_WEBAUTHN_ORIGINS", origin)
  vi.stubEnv("WALLET_COSIGNER_ENCRYPTION_KEY", Buffer.alloc(32, 7).toString("base64"))
  db.updateCosigner.mockResolvedValue({ count: 1 })
  db.grant.mockResolvedValue({ id: shareCGrantId })
})
afterEach(() => vi.unstubAllEnvs())

describe("share repair with compiled WASM", () => {
  it("reconstructs share A across begin and sigma with preserved helper state", async () => {
    const { core, shares } = await dkgShares()
    const publicPackage = shares[0].public_package()
    const publicPackageHash = createHash("sha256").update(publicPackage).digest("hex")
    const oldA = shares[0].export_secret_share()
    const shareB = shares[1].export_secret_share()
    const shareC = shares[2].export_secret_share()

    const helperC = new core.WasmRepairHelper(3, new Uint8Array(shareC), publicPackage)
    const refreshA = new core.WasmRefreshRound1(1)
    const refreshC = new core.WasmRefreshRound1(3)
    const refreshFromAHex = refreshA.package()
    const refreshFromCHex = refreshC.package()

    const encryptedShare = wrapCosignerShare(shareB, {
      userId, walletId, network: "signet", purpose: "share", publicPackageHash,
    })
    const walletRow = {
      id: walletId, userId, network: "signet", status: "ready", publicPackage, outputKey: shares[0].output_key(),
      cosigner: {
        encryptedShare, encryptionVersion: 1, repairState: null, repairHelperState: null,
        repairExpiresAt: null, pendingShare: null, repairShareCVerifiedAt: null,
      },
    }
    db.findWallet.mockResolvedValue(walletRow)

    let savedHelper: Buffer | null = null
    db.updateCosigner.mockImplementation(async (args: { data?: { repairHelperState?: Buffer } }) => {
      if (args.data?.repairHelperState) savedHelper = args.data.repairHelperState
      return { count: 1 }
    })

    const began = await beginShareRepair(userId, walletId, origin, {
      shareCGrantId,
      deltaFromCHex: "aa",
      refreshFromAHex: Buffer.from(refreshFromAHex).toString("hex"),
      refreshFromCHex: Buffer.from(refreshFromCHex).toString("hex"),
    })
    expect(savedHelper).toBeInstanceOf(Buffer)

    const deltaForC = Buffer.from(began.deltaForCHex, "hex")
    const deltaForB = helperC.delta_for(2)
    db.findWallet.mockResolvedValue({
      ...walletRow,
      cosigner: {
        ...walletRow.cosigner,
        repairHelperState: savedHelper,
        repairExpiresAt: new Date(Date.now() + 60_000),
      },
    })

    const sigma = await sigmaShareRepair(userId, walletId, origin, {
      shareCGrantId,
      deltaFromCHex: Buffer.from(deltaForB).toString("hex"),
    })
    const sigmaC = helperC.sigma(2, new Uint8Array(deltaForC))
    const repaired = core.repair_share_a(publicPackage, Buffer.from(sigma.sigmaBHex, "hex"), sigmaC)
    expect(Buffer.from(repaired.export_secret_share()).equals(Buffer.from(oldA))).toBe(true)

    const openedHelper = unwrapCosignerShare(savedHelper!, {
      userId, walletId, network: "signet", purpose: "repair-helper",
      publicPackageHash, repairGrantId: shareCGrantId,
    })
    expect(openedHelper.length).toBeGreaterThan(0)
    openedHelper.fill(0)
    for (const share of shares) share.free()
    shareB.fill(0)
    shareC.fill(0)
    oldA.fill(0)
    refreshA.free()
    refreshC.free()
    repaired.free()
  })
})