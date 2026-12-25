import { encryptFieldAsymmetric, looksLikeAsymmetricCiphertext, uint8ToHex } from "@/lib/crypto"
import { storedLabelHashForWrite } from "@/lib/client-lookup-label"
import { isReservedSavingsEnvelopeName } from "@/lib/constants"

export type EnvelopeSyncDraft = {
  id?: string
  name: string
  color: string
  icon?: string | null
  monthlyAllotment: number
}

export type EnvelopeSyncCrypto = {
  secretKey: Uint8Array | null
  publicKey: Uint8Array | null
  accountUsesEncryption: boolean
}

export type EnvelopeSyncPayloadItem = EnvelopeSyncDraft & { nameHash: string }

export async function buildEnvelopeSyncPayload(
  drafts: EnvelopeSyncDraft[],
  crypto: EnvelopeSyncCrypto,
): Promise<EnvelopeSyncPayloadItem[]> {
  const pubHex = crypto.publicKey ? uint8ToHex(crypto.publicKey) : null
  const out: EnvelopeSyncPayloadItem[] = []
  for (const d of drafts) {
    const trimmed = d.name.trim()
    const nameHash = await storedLabelHashForWrite(trimmed, {
      secretKey: crypto.secretKey,
      publicKeyHex: pubHex,
    })
    let name = trimmed
    if (
      crypto.publicKey &&
      crypto.accountUsesEncryption &&
      !isReservedSavingsEnvelopeName(trimmed) &&
      !looksLikeAsymmetricCiphertext(trimmed)
    ) {
      name = encryptFieldAsymmetric(trimmed, crypto.publicKey)
    }
    out.push({ ...d, name, nameHash })
  }
  return out
}

/** Match server envelope id by lookup digest when names are sealed. */
export function matchServerEnvelopeIdByHash(
  plaintextName: string,
  nameHash: string,
  server: Array<{ id: string; nameHash?: string | null }>,
): string | undefined {
  const hit = server.find((s) => s.nameHash && s.nameHash === nameHash)
  return hit?.id
}