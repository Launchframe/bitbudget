import { normalizePayeeKey } from "@/lib/payee-canonical"
import { hashStoredLabelKey } from "@/lib/client-sensitive-field"
import { assertPlaintextLabelLength } from "@/lib/sealed-field-limits"

export async function buildEncryptedPayeeAliasBody(
  sourceLabel: string,
  canonicalPayee: string,
  seal: (plaintext: string) => Promise<string>,
  publicKeyHex: string | null,
  lookupKeyBytes?: Uint8Array | null,
): Promise<{
  sourceNormalized: string
  canonicalPayee: string
  sourceHash: string
}> {
  const src = sourceLabel.trim()
  const canon = canonicalPayee.trim()
  assertPlaintextLabelLength(src, "sourceLabel")
  assertPlaintextLabelLength(canon, "canonicalPayee")
  const normalized = normalizePayeeKey(src)
  if (normalized.length < 2 || !canon) {
    throw new Error("Invalid payee alias")
  }
  return {
    sourceNormalized: await seal(normalized),
    canonicalPayee: await seal(canon),
    sourceHash: hashStoredLabelKey(normalized, publicKeyHex, lookupKeyBytes ?? null),
  }
}