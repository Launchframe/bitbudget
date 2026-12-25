import { openSealedString } from "@/lib/client-sensitive-field"
import { buildEncryptedPayeeAliasBody } from "@/lib/payee-alias-payload"
import { deriveLookupHmacKeyBytesClient } from "@/lib/label-lookup-hash-client"
import type { PayeeAliasRule } from "@/lib/payee-canonical"

export function decryptPayeeAliasRows(
  rows: Array<{ id?: string; sourceNormalized: string; canonicalPayee: string }>,
  secretKey: Uint8Array | null,
  locked: boolean,
): PayeeAliasRule[] {
  return rows.map((r) => ({
    sourceNormalized: openSealedString(r.sourceNormalized, secretKey, locked),
    canonicalPayee: openSealedString(r.canonicalPayee, secretKey, locked),
  }))
}

export async function postEncryptedPayeeAlias(
  sourceLabel: string,
  canonicalPayee: string,
  deps: {
    accountUsesEncryption: boolean
    publicKey: Uint8Array | null
    secretKey: Uint8Array | null
    publicKeyHex: string | null
    seal: (plaintext: string) => Promise<string>
  },
): Promise<Response> {
  const lookupKeyBytes = deps.secretKey
    ? await deriveLookupHmacKeyBytesClient(deps.secretKey)
    : null
  const body = await buildEncryptedPayeeAliasBody(
    sourceLabel,
    canonicalPayee,
    deps.seal,
    deps.publicKeyHex,
    lookupKeyBytes,
  )
  return fetch("/api/payee-aliases", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  })
}