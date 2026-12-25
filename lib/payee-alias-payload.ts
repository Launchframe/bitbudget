import { normalizePayeeKey } from "@/lib/payee-canonical"
import { hashStoredLabelKey } from "@/lib/client-sensitive-field"

export async function buildEncryptedPayeeAliasBody(
  sourceLabel: string,
  canonicalPayee: string,
  seal: (plaintext: string) => Promise<string>,
  publicKeyHex: string | null,
): Promise<{
  sourceNormalized: string
  canonicalPayee: string
  sourceHash: string
}> {
  const src = sourceLabel.trim()
  const canon = canonicalPayee.trim()
  const normalized = normalizePayeeKey(src)
  if (normalized.length < 2 || !canon) {
    throw new Error("Invalid payee alias")
  }
  return {
    sourceNormalized: await seal(normalized),
    canonicalPayee: await seal(canon),
    sourceHash: hashStoredLabelKey(normalized, publicKeyHex),
  }
}