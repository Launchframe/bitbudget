import {
  buildImportEnvelopeHashMaps,
  type ImportEnvelopeCrypto,
} from "@/lib/import-envelope-maps"

export async function attachImportEnvelopeMaps<
  T extends { envelopeMapping: Record<string, string> },
>(
  body: T,
  envelopeNames: Iterable<string>,
  crypto: ImportEnvelopeCrypto | null,
): Promise<T & { envelopeNameHashes?: Record<string, string>; envelopeSealedNames?: Record<string, string> }> {
  if (!crypto?.accountUsesEncryption) return body
  const maps = await buildImportEnvelopeHashMaps(
    envelopeNames,
    body.envelopeMapping,
    crypto,
  )
  return {
    ...body,
    envelopeNameHashes: maps.envelopeNameHashes,
    envelopeSealedNames: maps.envelopeSealedNames,
  }
}