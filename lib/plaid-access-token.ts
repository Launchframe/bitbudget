import { decryptServerSecret } from "@/lib/server-token-crypto"

/** Returns a Plaid API-ready access token from DB storage (plaintext or enc:v1). */
export function plaidAccessTokenForApi(storedAccessToken: string): string {
  return decryptServerSecret(storedAccessToken)
}