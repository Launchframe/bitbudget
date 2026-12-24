import { createHash, randomBytes } from "node:crypto"
import type { Prisma } from "@prisma/client"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { bytesToHex, hexToBytes } from "@/lib/wallet/public-data-tools"
import { challengeLifetimeMs, requireCreationConfig, walletProfileId, WalletError } from "@/lib/wallet/server/config"
import { consumeGrant, requireGrant, type GrantBinding } from "@/lib/wallet/server/grants"

const REPAIR_SHARE_C_GRANT_MS = 10 * 60 * 1000
const SHARE_C_SIGNATURE = z.string().regex(/^[0-9a-f]{128}$/)
const SYSTEM_CREDENTIAL = "repair-share-c"

export const repairShareCChallengeSchema = z.object({}).strict()
export const repairShareCProveSchema = z.object({
  challengeId: z.string().uuid(),
  shareCSignatureHex: SHARE_C_SIGNATURE,
}).strict()

export async function issueRepairShareCChallenge(userId: string, walletId: string, origin: string, network: string) {
  const { origins, rpId } = requireCreationConfig()
  if (!origins.includes(origin)) throw new WalletError(403, "origin-rejected")
  const wallet = await prisma.walletAccount.findFirst({
    where: { id: walletId, userId, status: "ready" },
    select: { publicPackage: true, network: true },
  })
  if (!wallet?.publicPackage || wallet.network !== network) throw new WalletError(404, "wallet-not-found")
  const message = randomBytes(32)
  const digestHex = bytesToHex(message)
  const challenge = await prisma.walletChallenge.create({
    data: {
      userId,
      walletId,
      network,
      operation: "repair-share-c",
      lineage: null,
      profileId: walletProfileId,
      digest: digestHex,
      challenge: randomBytes(24).toString("base64url"),
      payloadHash: createHash("sha256").update(wallet.publicPackage).digest("hex"),
      origin,
      rpId,
      expiresAt: new Date(Date.now() + challengeLifetimeMs),
    },
  })
  return { challengeId: challenge.id, challengeHex: digestHex }
}

export async function proveRepairShareC(
  userId: string,
  walletId: string,
  origin: string,
  network: string,
  raw: unknown,
): Promise<{ shareCGrantId: string; expiresAt: Date }> {
  const input = repairShareCProveSchema.parse(raw)
  const { origins, rpId } = requireCreationConfig()
  if (!origins.includes(origin)) throw new WalletError(403, "origin-rejected")
  const now = new Date()
  const challenge = await prisma.walletChallenge.findFirst({
    where: {
      id: input.challengeId,
      userId,
      walletId,
      network,
      operation: "repair-share-c",
      profileId: walletProfileId,
      consumedAt: null,
      expiresAt: { gt: now },
      origin,
      rpId,
    },
  })
  if (!challenge?.digest || !challenge.payloadHash) throw new WalletError(403, "challenge-rejected")
  const wallet = await prisma.walletAccount.findFirst({
    where: { id: walletId, userId },
    select: { publicPackage: true },
  })
  if (!wallet?.publicPackage) throw new WalletError(404, "wallet-not-found")
  if (createHash("sha256").update(wallet.publicPackage).digest("hex") !== challenge.payloadHash) {
    throw new WalletError(403, "challenge-rejected")
  }
  const { loadWalletMpc } = await import("@/lib/wallet/server/mpc")
  const core = await loadWalletMpc()
  const digest = hexToBytes(challenge.digest)
  const signature = hexToBytes(input.shareCSignatureHex)
  try {
    core.verify_share_possession(new Uint8Array(wallet.publicPackage), 3, digest, signature)
  } catch {
    throw new WalletError(403, "share-c-rejected")
  }
  const expiresAt = new Date(Date.now() + REPAIR_SHARE_C_GRANT_MS)
  const grant = await prisma.$transaction(async (tx) => {
    const claim = await tx.walletChallenge.updateMany({
      where: { id: challenge.id, consumedAt: null, expiresAt: { gt: now } },
      data: { consumedAt: now },
    })
    if (claim.count !== 1) throw new WalletError(403, "challenge-rejected")
    return tx.walletGrant.create({
      data: {
        userId,
        walletId,
        credentialId: SYSTEM_CREDENTIAL,
        operation: "repair-share-c",
        network,
        lineage: null,
        profileId: walletProfileId,
        digest: null,
        expiresAt,
      },
      select: { id: true },
    })
  })
  return { shareCGrantId: grant.id, expiresAt }
}

export function repairShareCBinding(userId: string, walletId: string, network: string): GrantBinding {
  return { userId, walletId, operation: "repair-share-c", network, lineage: null, profileId: walletProfileId, digest: null }
}

export async function requireRepairShareCGrant(grantId: string, binding: GrantBinding) {
  await requireGrant(grantId, binding)
}

export async function consumeRepairShareCGrant(tx: Prisma.TransactionClient, grantId: string, binding: GrantBinding) {
  await consumeGrant(tx, grantId, binding)
}

export async function markRepairShareCVerified(tx: Prisma.TransactionClient, walletId: string) {
  await tx.walletCosigner.updateMany({
    where: { walletId },
    data: { repairShareCVerifiedAt: new Date() },
  })
}

export function repairShareCRecentlyVerified(repairShareCVerifiedAt: Date | null | undefined, repairExpiresAt: Date | null | undefined): boolean {
  if (!repairShareCVerifiedAt || !repairExpiresAt) return false
  return repairExpiresAt.getTime() > Date.now() && repairShareCVerifiedAt.getTime() <= repairExpiresAt.getTime()
}