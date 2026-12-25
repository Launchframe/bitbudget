import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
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

/** Single write entry point — always encrypts OAuth tokens before persistence. */
export async function createConnectedEmailAccount(data: {
  userId: string
  provider: string
  email: string
  accessToken: string
  refreshToken?: string | null
}) {
  const tokens = encryptConnectedEmailTokensForWrite({
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
  })
  return prisma.connectedEmailAccount.create({
    data: {
      userId: data.userId,
      provider: data.provider,
      email: data.email,
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
    },
  })
}

export async function updateConnectedEmailAccountTokens(
  id: string,
  tokens: { accessToken: string; refreshToken?: string | null },
) {
  const enc = encryptConnectedEmailTokensForWrite(tokens)
  return prisma.connectedEmailAccount.update({
    where: { id },
    data: {
      accessToken: enc.accessToken,
      refreshToken: enc.refreshToken,
    },
  })
}

/** Best-effort migration for legacy plaintext OAuth token rows (cron / ops). */
export async function backfillPlaintextConnectedEmailTokens(limit = 50): Promise<number> {
  const rows = await prisma.connectedEmailAccount.findMany({ take: limit })
  let updated = 0
  for (const row of rows) {
    if (
      row.accessToken.startsWith("enc:v1:") &&
      (row.refreshToken == null || row.refreshToken.startsWith("enc:v1:"))
    ) {
      continue
    }
    const enc = encryptConnectedEmailTokensForWrite({
      accessToken: decryptOAuthTokenAtRest(row.accessToken) ?? row.accessToken,
      refreshToken:
        row.refreshToken == null
          ? null
          : decryptOAuthTokenAtRest(row.refreshToken) ?? row.refreshToken,
    })
    await prisma.connectedEmailAccount.update({
      where: { id: row.id },
      data: enc satisfies Prisma.ConnectedEmailAccountUpdateInput,
    })
    updated++
  }
  return updated
}