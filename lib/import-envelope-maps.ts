import { clientPrimaryNameHash } from "@/lib/client-label-hash"

export type ImportEnvelopeCrypto = {
  seedHex: string
  secretKey: Uint8Array
  publicKeyHex: string | null
  encryptName: (plaintext: string) => Promise<string>
  accountUsesEncryption: boolean
}

/** Build server-side envelope hash maps for CSV / statement import chunks. */
export async function buildImportEnvelopeHashMaps(
  envelopeNames: Iterable<string>,
  envelopeMapping: Record<string, string>,
  crypto: ImportEnvelopeCrypto,
): Promise<{ envelopeNameHashes: Record<string, string>; envelopeSealedNames: Record<string, string> }> {
  const envelopeNameHashes: Record<string, string> = {}
  const envelopeSealedNames: Record<string, string> = {}
  const names = new Set<string>()
  for (const n of envelopeNames) names.add(n)
  for (const csvName of Object.keys(envelopeMapping)) names.add(csvName)

  for (const name of names) {
    const lower = name.toLowerCase()
    envelopeNameHashes[lower] = await clientPrimaryNameHash(
      name,
      crypto.secretKey,
      crypto.publicKeyHex,
    )
    if (crypto.accountUsesEncryption) {
      envelopeSealedNames[lower] = await crypto.encryptName(name)
    }
  }
  return { envelopeNameHashes, envelopeSealedNames }
}