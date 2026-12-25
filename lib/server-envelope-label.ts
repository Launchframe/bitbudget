import { prisma } from "@/lib/db"
import {
  assertClientEncryptedString,
  hashStoredLabelKey,
} from "@/lib/client-sensitive-field"
import { primaryLabelLookupDigest } from "@/lib/label-lookup-hash"
import { assertSealedFieldLength } from "@/lib/sealed-field-limits"
import { encryptFieldForUser } from "@/lib/server-encrypt"

export type EnvelopeLabelWriteInput = {
  plaintextName: string
  /** Client-sealed ciphertext when encryption is enabled. */
  sealedName?: string
  /** Client-computed lookup digest (secret-key-derived preferred). */
  nameHash?: string
}

export async function resolveEnvelopeLabelCreateFields(
  userId: string,
  input: EnvelopeLabelWriteInput,
): Promise<{ name: string; nameHash: string }> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicKey: true, encryptedPrivacyKey: true },
  })
  const requiresEncryption = Boolean(user?.encryptedPrivacyKey?.trim())
  const pub = user?.publicKey ?? null

  if (input.sealedName && input.nameHash?.trim()) {
    assertSealedFieldLength(input.sealedName, "name")
    if (requiresEncryption) {
      assertClientEncryptedString(input.sealedName, { userHasEncryption: true, field: "name" })
    }
    return { name: input.sealedName, nameHash: input.nameHash.trim() }
  }
  if (input.nameHash?.trim() && !requiresEncryption) {
    return {
      name: input.plaintextName.trim(),
      nameHash: input.nameHash.trim(),
    }
  }

  const trimmed = input.plaintextName.trim()
  if (requiresEncryption && pub) {
    const sealed = encryptFieldForUser(trimmed, pub)
    if (!sealed) {
      throw new Error("Could not seal envelope name")
    }
    assertSealedFieldLength(sealed, "name")
    const nameHash = primaryLabelLookupDigest(trimmed, { userPublicKeyHex: pub })
    return { name: sealed, nameHash }
  }

  return {
    name: trimmed,
    nameHash: hashStoredLabelKey(trimmed, pub),
  }
}