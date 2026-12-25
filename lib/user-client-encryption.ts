import { prisma } from "@/lib/db"

export async function loadUserClientEncryptionMeta(userId: string): Promise<{
  requiresEncryption: boolean
  publicKeyHex: string | null
}> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicKey: true, encryptedPrivacyKey: true },
  })
  return {
    requiresEncryption: Boolean(row?.encryptedPrivacyKey?.trim()),
    publicKeyHex: row?.publicKey ?? null,
  }
}