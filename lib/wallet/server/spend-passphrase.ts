import { createHash } from "node:crypto"
import { z } from "zod"
import { prisma } from "@/lib/db"
import { requireCreationConfig, testNetworkSchema, walletProfileId, WalletError } from "@/lib/wallet/server/config"
import { unwrapCosignerShare, wrapCosignerShare } from "@/lib/wallet/server/encryption"
import { consumeGrant, requireGrant, type GrantBinding } from "@/lib/wallet/server/grants"
import {
  deriveSpendPassphraseKey,
  normalizeSpendPassphrase,
  openSealedShare,
  sealShareWithKey,
  spendPassphraseDigestFromKey,
  spendPassphraseSalt,
} from "@/lib/wallet/spend-passphrase"
import { assertPassphraseAttemptsAllowed, recordPassphraseFailure, recordPassphraseSuccess } from "@/lib/wallet/server/passphrase-guard"

export const armSpendPassphraseSchema = z.object({
  grantId: z.string().uuid(),
  passphrase: z.string().min(8).max(128),
  saltHex: z.string().regex(/^[0-9a-f]{32}$/),
  currentPassphrase: z.string().min(8).max(128).optional(),
}).strict()

export const checkSpendPassphraseSchema = z.object({
  check: z.literal(true),
  passphrase: z.string().min(8).max(128),
}).strict()

export const spendPassphrasePostSchema = z.union([armSpendPassphraseSchema, checkSpendPassphraseSchema])

/**
 * Unwrap share B. Version 1 (server key only) is refused: a spending
 * passphrase has to wrap the share before the co-signer will use it.
 * A wrong passphrase fails before the signing grant is burned.
 */
export async function openCosignerShare(envelope: Uint8Array, binding: { userId: string; walletId: string; network: string; publicPackageHash: string }, version: number, passphrase: string): Promise<Uint8Array> {
  if (version !== 2) throw new WalletError(409, "passphrase-required")
  await assertPassphraseAttemptsAllowed(binding.userId, binding.walletId)
  const inner = unwrapCosignerShare(envelope, { ...binding, purpose: "share" })
  try {
    const share = await openSealedShare(inner, passphrase)
    await prisma.$transaction(async (tx) => recordPassphraseSuccess(tx, binding.walletId))
    return share
  } catch (error) {
    if (error instanceof WalletError) throw error
    try {
      await recordPassphraseFailure(binding.userId, binding.walletId)
    } catch (locked) {
      if (locked instanceof WalletError) throw locked
    }
    throw new WalletError(403, "passphrase-rejected")
  } finally {
    inner.fill(0)
  }
}

export async function readSpendPassphraseArmed(userId: string, walletId: string): Promise<{ armed: boolean }> {
  const wallet = await prisma.walletAccount.findFirst({
    where: { id: walletId, userId },
    select: { cosigner: { select: { encryptionVersion: true } } },
  })
  if (!wallet) throw new WalletError(404, "wallet-not-found")
  return { armed: wallet.cosigner?.encryptionVersion === 2 }
}

/** Re-wrap share B under a new spending passphrase. The passphrase is not stored. */
export async function armSpendPassphrase(userId: string, walletId: string, origin: string, raw: unknown): Promise<{ armed: true }> {
  const { origins } = requireCreationConfig()
  if (!origins.includes(origin)) throw new WalletError(403, "origin-rejected")
  const input = armSpendPassphraseSchema.parse(raw)
  const wallet = await prisma.walletAccount.findFirst({
    where: { id: walletId, userId, status: "ready" },
    include: { cosigner: true },
  })
  if (!wallet?.publicPackage || !wallet.cosigner || !testNetworkSchema.safeParse(wallet.network).success) throw new WalletError(404, "wallet-not-found")
  const salt = spendPassphraseSalt(input.saltHex)
  let passphrase: string
  let digest: string
  let derivedKey: Uint8Array<ArrayBuffer> | undefined
  try {
    passphrase = normalizeSpendPassphrase(input.passphrase)
    derivedKey = await deriveSpendPassphraseKey(passphrase, salt)
    digest = await spendPassphraseDigestFromKey(salt, derivedKey)
  } catch {
    throw new WalletError(400, "passphrase-rejected")
  }
  const binding: GrantBinding = {
    userId, walletId, operation: "arm-passphrase", network: wallet.network, lineage: null, profileId: walletProfileId, digest,
  }
  await requireGrant(input.grantId, binding)
  const publicPackageHash = createHash("sha256").update(wallet.publicPackage).digest("hex")
  const cosignerBinding = { userId, walletId, network: wallet.network, publicPackageHash, purpose: "share" as const }
  const version = wallet.cosigner.encryptionVersion
  let share: Uint8Array
  if (version === 2) {
    if (!input.currentPassphrase) throw new WalletError(409, "passphrase-current-required")
    share = await openCosignerShare(new Uint8Array(wallet.cosigner.encryptedShare), cosignerBinding, 2, input.currentPassphrase)
  } else {
    share = unwrapCosignerShare(new Uint8Array(wallet.cosigner.encryptedShare), cosignerBinding)
  }
  let sealed: Uint8Array | undefined
  let wrapped: Buffer | undefined
  try {
    sealed = await sealShareWithKey(share, salt, derivedKey!)
    wrapped = wrapCosignerShare(sealed, cosignerBinding)
    await prisma.$transaction(async (tx) => {
      await consumeGrant(tx, input.grantId, binding)
      const updated = await tx.walletCosigner.updateMany({
        where: { walletId, encryptionVersion: version, encryptedShare: wallet.cosigner!.encryptedShare },
        data: { encryptedShare: wrapped!, encryptionVersion: 2 },
      })
      if (updated.count !== 1) throw new WalletError(409, "passphrase-rejected")
    })
  } finally {
    share.fill(0)
    sealed?.fill(0)
    derivedKey?.fill(0)
  }
  return { armed: true }
}

/** Prove the spending passphrase opens share B. Does not return the share or change it. */
export async function checkSpendPassphrase(userId: string, walletId: string, origin: string, passphrase: string): Promise<{ ok: true }> {
  const { origins } = requireCreationConfig()
  if (!origins.includes(origin)) throw new WalletError(403, "origin-rejected")
  const wallet = await prisma.walletAccount.findFirst({
    where: { id: walletId, userId },
    select: { network: true, publicPackage: true, cosigner: true },
  })
  if (!wallet?.publicPackage || !wallet.cosigner) throw new WalletError(404, "wallet-not-found")
  if (wallet.cosigner.encryptionVersion !== 2) throw new WalletError(409, "passphrase-required")
  const publicPackageHash = createHash("sha256").update(wallet.publicPackage).digest("hex")
  const secret = await openCosignerShare(new Uint8Array(wallet.cosigner.encryptedShare), {
    userId, walletId, network: wallet.network, publicPackageHash,
  }, 2, passphrase)
  secret.fill(0)
  return { ok: true }
}
