import { prisma } from "@/lib/db"
import {
  hashPayeeForMapping,
  hashPayeeLegacy,
  payeeMatchHashesForUser,
} from "@/lib/payee-hash"
import {
  collapsePayeeSoftKey,
  matchLongestAlias,
  normalizePayeeKey,
  type PayeeAliasRule,
} from "@/lib/payee-canonical"
import {
  buildPayeeMatchKeys,
  fuzzyMatchCollapsedKey,
  levenshteinDistance,
} from "@/lib/payee-match-keys"
import { hashStoredLabelKey } from "@/lib/client-sensitive-field"
import { encryptFieldForUser } from "@/lib/server-encrypt"
import { loadUserClientEncryptionMeta } from "@/lib/user-client-encryption"

interface MatchResult {
  envelopeId: string
  confidence: number
}

/** @deprecated Use normalizePayeeKey from payee-canonical — kept for API stability. */
export function normalizePayee(payee: string): string {
  return normalizePayeeKey(payee)
}

/** @deprecated Prefer {@link hashPayeeLegacy} or keyed hashes via {@link payeeMatchHashesForUser}. */
export function hashPayee(normalizedPayee: string): string {
  return hashPayeeLegacy(normalizedPayee)
}

/** @deprecated Use {@link payeeMatchHashesForUser} with the user's public key. */
export function payeeMatchHashes(payee: string): string[] {
  return payeeMatchHashesForUser(payee, null)
}

async function userPublicKeyHex(userId: string): Promise<string | null> {
  const row = await prisma.user.findUnique({
    where: { id: userId },
    select: { publicKey: true },
  })
  return row?.publicKey ?? null
}

/**
 * Local envelope matching: payee history (hashed + fuzzy variants), optional Plaid category.
 * No external network calls — misses return null → pending review queue.
 */
export async function matchEnvelope(
  userId: string,
  payee: string,
  plaidCategoryId?: string,
): Promise<MatchResult | null> {
  const historyMatch = await matchByHistory(userId, payee)
  if (historyMatch) return historyMatch

  if (plaidCategoryId) {
    const categoryMatch = matchByCategory(userId, plaidCategoryId)
    if (categoryMatch) return categoryMatch
  }

  return null
}

async function loadUserAliases(userId: string): Promise<PayeeAliasRule[]> {
  const rows = await prisma.payeeDisplayAlias.findMany({
    where: { userId },
    select: { id: true, sourceNormalized: true, canonicalPayee: true },
  })
  return rows
    .filter(
      (r) =>
        !looksLikeAliasCiphertext(r.sourceNormalized) &&
        !looksLikeAliasCiphertext(r.canonicalPayee),
    )
    .map((r) => ({
      id: r.id,
      sourceNormalized: r.sourceNormalized,
      canonicalPayee: r.canonicalPayee,
    }))
}

function looksLikeAliasCiphertext(value: string): boolean {
  return /^[A-Za-z0-9+/]{44,}={0,2}$/.test(value) && value.length % 4 === 0
}

function resolveAliasCanonical(payee: string, aliases: PayeeAliasRule[]): string | null {
  const hit = matchLongestAlias(payee, aliases)
  return hit?.canonicalPayee ?? null
}

function fuzzyResolveAliasCanonical(
  payee: string,
  aliases: PayeeAliasRule[],
): PayeeAliasRule | null {
  const collapsed = collapsePayeeSoftKey(payee)
  if (collapsed.length < 3) return null

  let best: PayeeAliasRule | null = null
  let bestDist = Number.POSITIVE_INFINITY

  for (const alias of aliases) {
    const src = collapsePayeeSoftKey(alias.sourceNormalized)
    const canon = collapsePayeeSoftKey(alias.canonicalPayee)
    for (const candidate of [src, canon]) {
      if (candidate.length < 3) continue
      if (!fuzzyMatchCollapsedKey(collapsed, candidate)) continue
      const dist = levenshteinDistance(collapsed, candidate)
      if (dist < bestDist) {
        bestDist = dist
        best = alias
      }
    }
  }
  return best
}

async function lookupHashes(
  userId: string,
  payeeStrings: string[],
  confidence: number,
): Promise<MatchResult | null> {
  const hashes = new Set<string>()
  const pubKey = await userPublicKeyHex(userId)
  for (const p of payeeStrings) {
    if (!p.trim()) continue
    for (const h of payeeMatchHashesForUser(p, pubKey)) {
      hashes.add(h)
    }
  }
  if (hashes.size === 0) return null

  const mapping = await prisma.payeeEnvelopeMapping.findFirst({
    where: { userId, payeeHash: { in: [...hashes] } },
    orderBy: { count: "desc" },
    select: { envelopeId: true, count: true },
  })

  if (!mapping) return null
  return { envelopeId: mapping.envelopeId, confidence }
}

/**
 * Payee history: saved aliases + hashed keys (exact + statement variants + fuzzy alias).
 */
export async function matchByHistory(
  userId: string,
  payee: string,
): Promise<MatchResult | null> {
  const aliases = await loadUserAliases(userId)

  const aliasCanonical = resolveAliasCanonical(payee, aliases)
  if (aliasCanonical) {
    const hit = await lookupHashes(userId, [payee, aliasCanonical], 0.95)
    if (hit) return hit
  }

  const direct = await lookupHashes(userId, [payee], 0.92)
  if (direct) return direct

  const fuzzyAlias = fuzzyResolveAliasCanonical(payee, aliases)
  if (fuzzyAlias) {
    const hit = await lookupHashes(
      userId,
      [fuzzyAlias.canonicalPayee, payee],
      0.88,
    )
    if (hit) return hit
  }

  return null
}

/**
 * Map Plaid merchant category codes to envelopes.
 * Placeholder — returns null until Plaid integration is built.
 */
export function matchByCategory(
  userId: string,
  plaidCategoryId: string,
): MatchResult | null {
  void userId
  void plaidCategoryId
  return null
}

/**
 * Upsert hashed payee keys when a user confirms a transaction.
 * Multiple hashes per merchant (variants) share the same envelope mapping.
 */
export async function recordPayeeMappingByHashes(
  userId: string,
  payeeHashes: string[],
  envelopeId: string,
): Promise<void> {
  const unique = [...new Set(payeeHashes.map((h) => h.trim()).filter(Boolean))]
  if (unique.length === 0) return
  await Promise.all(
    unique.map((payeeHash) =>
      prisma.payeeEnvelopeMapping.upsert({
        where: { userId_payeeHash: { userId, payeeHash } },
        create: { userId, payeeHash, envelopeId, count: 1 },
        update: { envelopeId, count: { increment: 1 } },
      }),
    ),
  )
}

export async function recordPayeeMapping(
  userId: string,
  payee: string,
  envelopeId: string,
): Promise<void> {
  const { matchKeys } = buildPayeeMatchKeys(payee)
  if (matchKeys.length === 0) return

  const pubKey = await userPublicKeyHex(userId)

  await Promise.all(
    matchKeys.map((key) => {
      const hash = hashPayeeForMapping(key, pubKey)
      return prisma.payeeEnvelopeMapping.upsert({
        where: { userId_payeeHash: { userId, payeeHash: hash } },
        create: { userId, payeeHash: hash, envelopeId, count: 1 },
        update: { envelopeId, count: { increment: 1 } },
      })
    }),
  )
}

/**
 * Persist a user-defined alias (statement descriptor → canonical payee) and
 * envelope mapping hashes for future local matching.
 */
export async function recordPayeeAliasAndMapping(
  userId: string,
  sourceLabel: string,
  canonicalPayee: string,
  envelopeId: string,
): Promise<void> {
  const sourceNormalized = normalizePayeeKey(sourceLabel)
  if (sourceNormalized.length < 2) return
  const canon = canonicalPayee.trim()
  if (!canon) return

  const { requiresEncryption, publicKeyHex } = await loadUserClientEncryptionMeta(userId)
  const sourceHash = hashStoredLabelKey(sourceNormalized, publicKeyHex)
  let sourceStored = sourceNormalized
  let canonStored = canon
  if (requiresEncryption && publicKeyHex) {
    sourceStored = encryptFieldForUser(sourceNormalized, publicKeyHex) ?? sourceNormalized
    canonStored = encryptFieldForUser(canon, publicKeyHex) ?? canon
  }

  await prisma.payeeDisplayAlias.upsert({
    where: {
      userId_sourceHash: { userId, sourceHash },
    },
    create: {
      userId,
      sourceHash,
      sourceNormalized: sourceStored,
      canonicalPayee: canonStored,
    },
    update: { canonicalPayee: canonStored, sourceNormalized: sourceStored },
  })

  await recordPayeeMapping(userId, sourceLabel, envelopeId)
  if (normalizePayeeKey(canon) !== sourceNormalized) {
    await recordPayeeMapping(userId, canon, envelopeId)
  }
}