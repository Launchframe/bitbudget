import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import { WalletError } from "@/lib/wallet/server/config"
import { watchBundleCiphertextSchema } from "@/lib/wallet/watch-bundle"

export interface WatchBundleView {
  revision: number
  ciphertext: string | null
  conflict: boolean
}

async function ownedWallet(userId: string, walletId: string) {
  const wallet = await prisma.walletAccount.findFirst({ where: { id: walletId, userId }, select: { id: true } })
  if (!wallet) throw new WalletError(404, "wallet-not-found")
}

function encode(bytes: Uint8Array): string {
  const text = Buffer.from(bytes).toString("utf8")
  const parsed = watchBundleCiphertextSchema.safeParse(text)
  if (!parsed.success) throw new WalletError(500, "wallet-service-unavailable")
  return parsed.data
}

/** Current bundle, or revision 0 when this wallet has never saved one. */
export async function readWatchBundle(userId: string, walletId: string): Promise<WatchBundleView> {
  await ownedWallet(userId, walletId)
  const row = await prisma.walletWatchBundle.findUnique({ where: { walletId } })
  if (!row || row.userId !== userId) return { revision: 0, ciphertext: null, conflict: false }
  return { revision: row.revision, ciphertext: encode(row.ciphertext), conflict: false }
}

/**
 * Compare-and-swap on `expectedRevision`. A mismatch returns the current row
 * and writes nothing, so two devices cannot silently clobber each other.
 */
export async function writeWatchBundle(userId: string, walletId: string, ciphertext: string, expectedRevision: number): Promise<WatchBundleView> {
  await ownedWallet(userId, walletId)
  const bytes = Buffer.from(ciphertext, "utf8")
  const current = await prisma.walletWatchBundle.findUnique({ where: { walletId } })
  if (current && current.userId !== userId) throw new WalletError(404, "wallet-not-found")
  const revision = current?.revision ?? 0
  if (revision !== expectedRevision) {
    return { revision, ciphertext: current ? encode(current.ciphertext) : null, conflict: true }
  }
  if (!current) {
    try {
      await prisma.walletWatchBundle.create({ data: { walletId, userId, ciphertext: bytes, revision: 1 } })
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const raced = await prisma.walletWatchBundle.findUnique({ where: { walletId } })
        if (raced && raced.userId !== userId) throw new WalletError(404, "wallet-not-found")
        return { revision: raced?.revision ?? 0, ciphertext: raced ? encode(raced.ciphertext) : null, conflict: true }
      }
      throw error
    }
    return { revision: 1, ciphertext, conflict: false }
  }
  const updated = await prisma.walletWatchBundle.updateMany({
    where: { walletId, userId, revision: expectedRevision },
    data: { ciphertext: bytes, revision: { increment: 1 } },
  })
  if (updated.count !== 1) {
    const raced = await prisma.walletWatchBundle.findUnique({ where: { walletId } })
    if (raced && raced.userId !== userId) throw new WalletError(404, "wallet-not-found")
    return { revision: raced?.revision ?? revision, ciphertext: raced ? encode(raced.ciphertext) : null, conflict: true }
  }
  return { revision: expectedRevision + 1, ciphertext, conflict: false }
}
