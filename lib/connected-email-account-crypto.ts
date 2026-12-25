import {
  decryptOAuthTokenAtRest,
  encryptOAuthTokenAtRest,
} from "@/lib/app-token-encrypt"

export function encryptConnectedEmailTokensForWrite(row: {
  accessToken: string
  refreshToken?: string | null
}): { accessToken: string; refreshToken: string | null } {
  return {
    accessToken: encryptOAuthTokenAtRest(row.accessToken) ?? row.accessToken,
    refreshToken:
      row.refreshToken == null || row.refreshToken === ""
        ? null
        : encryptOAuthTokenAtRest(row.refreshToken),
  }
}

export function decryptConnectedEmailTokensFromRow(row: {
  accessToken: string
  refreshToken?: string | null
}): { accessToken: string; refreshToken: string | null } {
  return {
    accessToken: decryptOAuthTokenAtRest(row.accessToken) ?? row.accessToken,
    refreshToken:
      row.refreshToken == null ? null : decryptOAuthTokenAtRest(row.refreshToken) ?? null,
  }
}