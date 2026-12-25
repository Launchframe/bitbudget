import { createHash } from "node:crypto"
import type { Prisma } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { bytesToHex, hexToBytes } from "@/lib/wallet/public-data-tools"
import { requireCreationConfig, testNetworkSchema, WalletError } from "@/lib/wallet/server/config"
import { unwrapCosignerShare, wrapCosignerShare } from "@/lib/wallet/server/encryption"
import {
  consumeRepairShareCGrant,
  markRepairShareCVerified,
  repairShareCRecentlyVerified,
  repairShareCBinding,
  requireRepairShareCGrant,
} from "@/lib/wallet/server/share-c-proof"
import { openCosignerShare } from "@/lib/wallet/server/spend-passphrase"
import { deriveSpendPassphraseKey, normalizeSpendPassphrase, sealShareWithKey } from "@/lib/wallet/spend-passphrase"

const material = z.string().regex(/^(?:[0-9a-f]{2}){1,12000}$/)
const shareCGrantId = z.string().uuid()

export const repairBeginSchema = z.object({
  shareCGrantId,
  deltaFromCHex: material,
  refreshFromAHex: material,
  refreshFromCHex: material,
  passphrase: z.string().min(8).max(128).optional(),
}).strict()
export const repairSigmaSchema = z.object({
  shareCGrantId,
  deltaFromCHex: material,
  passphrase: z.string().min(8).max(128).optional(),
}).strict()
export const repairFinishSchema = z.object({
  shareCGrantId,
  round2FromAHex: material,
  round2FromCHex: material,
  passphrase: z.string().min(8).max(128).optional(),
}).strict()

const REPAIR_TTL_MS = 10 * 60 * 1000

interface RefreshRound {
  package(): Uint8Array
  stored_package(id: number): Uint8Array
  export_b_state(fromA: Uint8Array, fromC: Uint8Array): Uint8Array
  advance(peerOne: number, packageOne: Uint8Array, peerTwo: number, packageTwo: Uint8Array): {
    take_message(id: number): Uint8Array
    finish(share: Uint8Array, publicPackage: Uint8Array, peerOne: number, packageOne: Uint8Array, peerTwo: number, packageTwo: Uint8Array): { export_secret_share(): Uint8Array; public_package(): Uint8Array; output_key(): Uint8Array }
  }
}

type WasmRepairHelperInstance = {
  delta_for(peer: number): Uint8Array
  export_state(): Uint8Array
  sigma(peer: number, delta: Uint8Array): Uint8Array
}

interface RepairCore {
  WasmRepairHelper: {
    new (id: number, share: Uint8Array, publicPackage: Uint8Array): WasmRepairHelperInstance
    restoreState(bytes: Uint8Array): WasmRepairHelperInstance
  }
  WasmRefreshRound1: { new (id: number): RefreshRound; restore_b_state(bytes: Uint8Array): RefreshRound }
}

async function readyWallet(userId: string, walletId: string, origin: string) {
  const { origins } = requireCreationConfig()
  if (!origins.includes(origin)) throw new WalletError(403, "origin-rejected")
  const wallet = await prisma.walletAccount.findFirst({
    where: { id: walletId, userId, status: "ready" },
    include: { cosigner: true },
  })
  const cosigner = wallet?.cosigner
  if (!wallet?.publicPackage || !cosigner || !testNetworkSchema.safeParse(wallet.network).success) throw new WalletError(404, "wallet-not-found")
  return {
    userId: wallet.userId, id: wallet.id, network: wallet.network, outputKey: wallet.outputKey,
    publicPackage: wallet.publicPackage, cosigner,
  }
}

function binding(userId: string, walletId: string, network: string, publicPackage: Uint8Array) {
  return {
    userId, walletId, network, purpose: "dkg-state" as const,
    publicPackageHash: createHash("sha256").update(publicPackage).digest("hex"),
  }
}

function repairHelperBinding(userId: string, walletId: string, network: string, publicPackage: Uint8Array, repairGrantId: string) {
  return {
    userId, walletId, network, purpose: "repair-helper" as const,
    publicPackageHash: createHash("sha256").update(publicPackage).digest("hex"),
    repairGrantId,
  }
}

function rejectZeroMaterial(hex: string) {
  const bytes = hexToBytes(hex)
  if (!bytes.length || bytes.every((byte) => byte === 0)) throw new WalletError(400, "invalid-request")
}

async function openShare(wallet: { userId: string; id: string; network: string; publicPackage: Uint8Array; cosigner: { encryptedShare: Uint8Array; encryptionVersion: number } }, passphrase?: string) {
  const shareBinding = { ...binding(wallet.userId, wallet.id, wallet.network, wallet.publicPackage), purpose: "share" as const }
  if (wallet.cosigner.encryptionVersion === 2) {
    if (!passphrase) throw new WalletError(409, "passphrase-required")
    return openCosignerShare(new Uint8Array(wallet.cosigner.encryptedShare), shareBinding, 2, passphrase)
  }
  return unwrapCosignerShare(new Uint8Array(wallet.cosigner.encryptedShare), shareBinding)
}

/**
 * Share B helps recreate A, then starts a refresh. The live co-signer share is not replaced.
 * Recovery is not tier-gated. Share C possession is required before any repair material is released.
 */
export async function beginShareRepair(userId: string, walletId: string, origin: string, raw: unknown) {
  const input = repairBeginSchema.parse(raw)
  rejectZeroMaterial(input.deltaFromCHex)
  const wallet = await readyWallet(userId, walletId, origin)
  await requireRepairShareCGrant(input.shareCGrantId, repairShareCBinding(userId, walletId, wallet.network))
  const repairOpen = wallet.cosigner.repairExpiresAt && wallet.cosigner.repairExpiresAt.getTime() > Date.now()
  if (repairOpen && (wallet.cosigner.repairState || wallet.cosigner.pendingShare)) {
    throw new WalletError(409, "repair-in-progress")
  }
  const secret = await openShare(wallet, input.passphrase)
  try {
    const { loadWalletMpc } = await import("@/lib/wallet/server/mpc")
    const core = await loadWalletMpc() as unknown as RepairCore
    const helper = new core.WasmRepairHelper(2, secret, new Uint8Array(wallet.publicPackage))
    const delta = helper.delta_for(3)
    const helperState = helper.export_state()
    const wrappedHelper = wrapCosignerShare(helperState, repairHelperBinding(userId, walletId, wallet.network, wallet.publicPackage, input.shareCGrantId))
    helperState.fill(0)
    const refresh = new core.WasmRefreshRound1(2)
    const refreshPackage = refresh.package()
    const state = refresh.export_b_state(hexToBytes(input.refreshFromAHex), hexToBytes(input.refreshFromCHex))
    const wrapped = wrapCosignerShare(state, binding(userId, walletId, wallet.network, wallet.publicPackage))
    state.fill(0)
    const saved = await prisma.walletCosigner.updateMany({
      where: {
        walletId, encryptedShare: wallet.cosigner.encryptedShare,
        OR: [{ pendingShare: null }, { repairExpiresAt: { lte: new Date() } }],
      },
      data: {
        repairState: wrapped,
        repairHelperState: wrappedHelper,
        repairExpiresAt: new Date(Date.now() + REPAIR_TTL_MS),
        pendingShare: null,
        pendingPublicPackage: null,
        repairShareCVerifiedAt: new Date(),
      },
    })
    if (saved.count !== 1) throw new WalletError(409, "wallet-state-changed")
    return { deltaForCHex: bytesToHex(delta), refreshFromBHex: bytesToHex(refreshPackage) }
  } finally {
    secret.fill(0)
  }
}

/** Release B's sigma for C's delta only after Share C possession is proven (never with delta_for(C) in the same response). */
export async function sigmaShareRepair(userId: string, walletId: string, origin: string, raw: unknown) {
  const input = repairSigmaSchema.parse(raw)
  rejectZeroMaterial(input.deltaFromCHex)
  const wallet = await readyWallet(userId, walletId, origin)
  await requireRepairShareCGrant(input.shareCGrantId, repairShareCBinding(userId, walletId, wallet.network))
  if (!wallet.cosigner.repairHelperState || !wallet.cosigner.repairExpiresAt || wallet.cosigner.repairExpiresAt.getTime() <= Date.now()) {
    throw new WalletError(409, "repair-required")
  }
  const helperBytes = unwrapCosignerShare(
    new Uint8Array(wallet.cosigner.repairHelperState),
    repairHelperBinding(userId, walletId, wallet.network, wallet.publicPackage, input.shareCGrantId),
  )
  try {
    const { loadWalletMpc } = await import("@/lib/wallet/server/mpc")
    const core = await loadWalletMpc() as unknown as RepairCore
    const helper = core.WasmRepairHelper.restoreState(new Uint8Array(helperBytes))
    const sigma = helper.sigma(3, hexToBytes(input.deltaFromCHex))
    const cleared = await prisma.walletCosigner.updateMany({
      where: {
        walletId,
        encryptedShare: wallet.cosigner.encryptedShare,
        repairHelperState: wallet.cosigner.repairHelperState,
        repairExpiresAt: { gt: new Date() },
      },
      data: { repairHelperState: null },
    })
    if (cleared.count !== 1) throw new WalletError(409, "wallet-state-changed")
    return { sigmaBHex: bytesToHex(sigma) }
  } finally {
    helperBytes.fill(0)
  }
}

/** Finish B's refresh and store the new share aside. Signing still uses the previous share. */
export async function finishShareRepair(userId: string, walletId: string, origin: string, raw: unknown) {
  const input = repairFinishSchema.parse(raw)
  const wallet = await readyWallet(userId, walletId, origin)
  const shareCBinding = repairShareCBinding(userId, walletId, wallet.network)
  await requireRepairShareCGrant(input.shareCGrantId, shareCBinding)
  if (!wallet.cosigner.repairState || !wallet.cosigner.repairExpiresAt || wallet.cosigner.repairExpiresAt.getTime() <= Date.now()) {
    throw new WalletError(409, "repair-required")
  }
  if (!repairShareCRecentlyVerified(wallet.cosigner.repairShareCVerifiedAt, wallet.cosigner.repairExpiresAt)) {
    throw new WalletError(403, "share-c-rejected")
  }
  const secret = await openShare(wallet, input.passphrase)
  const state = unwrapCosignerShare(new Uint8Array(wallet.cosigner.repairState), binding(userId, walletId, wallet.network, wallet.publicPackage))
  try {
    const { loadWalletMpc } = await import("@/lib/wallet/server/mpc")
    const core = await loadWalletMpc() as unknown as RepairCore
    const refresh = core.WasmRefreshRound1.restore_b_state(new Uint8Array(state))
    const round2 = refresh.advance(1, refresh.stored_package(1), 3, refresh.stored_package(3))
    const toA = round2.take_message(1)
    const toC = round2.take_message(3)
    const refreshed = round2.finish(secret, new Uint8Array(wallet.publicPackage), 1, hexToBytes(input.round2FromAHex), 3, hexToBytes(input.round2FromCHex))
    const next = refreshed.export_secret_share()
    const nextPublic = refreshed.public_package()
    const nextOutput = refreshed.output_key()
    if (!wallet.outputKey || Buffer.from(nextOutput).compare(Buffer.from(wallet.outputKey)) !== 0) throw new WalletError(409, "group-key-changed")
    let sealed: Uint8Array = next
    if (wallet.cosigner.encryptionVersion === 2) {
      if (!input.passphrase) throw new WalletError(409, "passphrase-required")
      const salt = crypto.getRandomValues(new Uint8Array(16))
      const key = await deriveSpendPassphraseKey(normalizeSpendPassphrase(input.passphrase), salt)
      try {
        sealed = await sealShareWithKey(next, salt, key)
      } finally {
        key.fill(0)
      }
    }
    const wrapped = wrapCosignerShare(sealed, {
      userId, walletId, network: wallet.network, purpose: "share",
      publicPackageHash: createHash("sha256").update(nextPublic).digest("hex"),
    })
    if (sealed !== next) sealed.fill(0)
    next.fill(0)
    await prisma.$transaction(async (tx) => {
      const saved = await tx.walletCosigner.updateMany({
        where: { walletId, encryptedShare: wallet.cosigner.encryptedShare, repairState: wallet.cosigner.repairState },
        data: { pendingShare: wrapped, pendingPublicPackage: Buffer.from(nextPublic), repairState: null, repairHelperState: null },
      })
      if (saved.count !== 1) throw new WalletError(409, "wallet-state-changed")
      await markRepairShareCVerified(tx, walletId)
      await consumeRepairShareCGrant(tx, input.shareCGrantId, shareCBinding)
    })
    return { refreshToAHex: bytesToHex(toA), refreshToCHex: bytesToHex(toC) }
  } finally {
    secret.fill(0)
    state.fill(0)
  }
}

/** Swap the pending co-signer share into place. Called only inside the recovery passkey transaction. */
export async function promoteRecoveredCosigner(tx: Prisma.TransactionClient, walletId: string) {
  const row = await tx.walletCosigner.findFirst({
    where: { walletId },
    select: { pendingShare: true, pendingPublicPackage: true, repairExpiresAt: true, repairShareCVerifiedAt: true },
  })
  if (!row?.pendingShare || !row.pendingPublicPackage || !row.repairExpiresAt || row.repairExpiresAt.getTime() <= Date.now()) {
    throw new WalletError(409, "repair-required")
  }
  if (!repairShareCRecentlyVerified(row.repairShareCVerifiedAt, row.repairExpiresAt)) {
    throw new WalletError(403, "share-c-rejected")
  }
  const account = await tx.walletAccount.findFirst({ where: { id: walletId }, select: { publicPackage: true } })
  if (!account?.publicPackage) throw new WalletError(409, "repair-required")
  const updated = await tx.walletCosigner.updateMany({
    where: { walletId, pendingShare: row.pendingShare, repairExpiresAt: { gt: new Date() } },
    data: {
      encryptedShare: row.pendingShare,
      pendingShare: null,
      pendingPublicPackage: null,
      repairState: null,
      repairHelperState: null,
      repairExpiresAt: null,
      repairShareCVerifiedAt: null,
    },
  })
  if (updated.count !== 1) throw new WalletError(409, "repair-required")
  const moved = await tx.walletAccount.updateMany({
    where: { id: walletId, publicPackage: account.publicPackage },
    data: { publicPackage: row.pendingPublicPackage },
  })
  if (moved.count !== 1) throw new WalletError(409, "repair-required")
}