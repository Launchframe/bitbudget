import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { sigmaShareRepair } from "@/lib/wallet/server/share-repair"
import { loadWalletMpc } from "@/lib/wallet/server/mpc"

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
  return { core, shares, publicPackage: shares[0].public_package() }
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

describe("repair helper regression (unit)", () => {
  it("refuses sigma when persisted helper state is missing", async () => {
    db.findWallet.mockResolvedValue({
      id: walletId, userId, network: "signet", status: "ready",
      publicPackage: Buffer.alloc(32), outputKey: Buffer.alloc(32),
      cosigner: {
        encryptedShare: Buffer.alloc(40), encryptionVersion: 1,
        repairHelperState: null, repairExpiresAt: new Date(Date.now() + 60_000),
      },
    })
    await expect(sigmaShareRepair(userId, walletId, origin, {
      shareCGrantId,
      deltaFromCHex: "0102",
    })).rejects.toThrow("repair-required")
  })
})

describe("repair helper regression (integration)", () => {
  it("fail-before: a newly started B helper yields a different sigma than the begin helper; pass-after: export/restore matches begin", async () => {
    const { core, shares, publicPackage } = await dkgShares()
    const shareB = shares[1].export_secret_share()
    const shareC = shares[2].export_secret_share()
    const helperC = new core.WasmRepairHelper(3, shareC, publicPackage)
    const deltaForB = helperC.delta_for(2)
    const beginHelper = new core.WasmRepairHelper(2, shareB, publicPackage)
    const deltaForC = beginHelper.delta_for(3)
    const goodSigmaB = beginHelper.export_state()
    const restored = core.WasmRepairHelper.restoreState(goodSigmaB)
    const sigmaFromStored = restored.sigma(3, deltaForB)
    const freshSigmaB = new core.WasmRepairHelper(2, shareB, publicPackage).sigma(3, deltaForB)
    expect(Buffer.from(freshSigmaB)).not.toEqual(Buffer.from(sigmaFromStored))
    const sigmaC = helperC.sigma(2, deltaForC)
    expect(() => core.repair_share_a(publicPackage, freshSigmaB, sigmaC)).toThrow()
    const repaired = core.repair_share_a(publicPackage, sigmaFromStored, sigmaC)
    expect(Buffer.from(repaired.export_secret_share()).equals(Buffer.from(shares[0].export_secret_share()))).toBe(true)
    for (const share of shares) share.free()
    repaired.free()
    shareB.fill(0)
    shareC.fill(0)
    goodSigmaB.fill(0)
  })
})