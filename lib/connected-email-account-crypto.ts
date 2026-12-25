import { Prisma } from "@prisma/client"
import { prisma } from "@/lib/db"
import {
  decryptOAuthTokenAtRest,
  encryptOAuthTokenAtRest,
  isAppDataEncryptionKeyConfigured,
} from "@/lib/app-token-encrypt"

const APP_ENCRYPTED_TOKEN_PREFIX = "enc:v1:"

/** Rows that still have legacy plaintext OAuth tokens in either column. */
export function plaintextConnectedEmailTokenWhere(): Prisma.ConnectedEmailAccountWhereInput {
  return {
    OR: [
      { NOT: { accessToken: { startsWith: APP_ENCRYPTED_TOKEN_PREFIX } } },
      {
        AND: [
          { refreshToken: { not: null } },
          { NOT: { refreshToken: { startsWith: APP_ENCRYPTED_TOKEN_PREFIX } } },
        ],
      },
    ],
  }
}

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
  const data: Prisma.ConnectedEmailAccountUpdateInput = {
    accessToken: encryptOAuthTokenAtRest(tokens.accessToken) ?? tokens.accessToken,
  }
  if (tokens.refreshToken !== undefined) {
    data.refreshToken =
      tokens.refreshToken == null || tokens.refreshToken === ""
        ? null
        : encryptOAuthTokenAtRest(tokens.refreshToken)
  }
  return prisma.connectedEmailAccount.update({
    where: { id },
    data,
  })
}

/** Best-effort migration for legacy plaintext OAuth token rows (cron / ops). */
export async function backfillPlaintextConnectedEmailTokens(limit = 50): Promise<number> {
  if (!isAppDataEncryptionKeyConfigured()) return 0

  const rows = await prisma.connectedEmailAccount.findMany({
    where: plaintextConnectedEmailTokenWhere(),
    orderBy: { id: "asc" },
    take: limit,
  })
  let updated = 0
  for (const row of rows) {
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