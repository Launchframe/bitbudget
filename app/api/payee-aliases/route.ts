import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { looksLikeAsymmetricCiphertext } from "@/lib/crypto"
import { normalizePayeeKey } from "@/lib/payee-canonical"
import {
  ALIAS_LOOKUP_PREFIX,
  legacyPayeeAliasLookupKey,
} from "@/lib/payee-alias-storage"

const MAX_PLAINTEXT_LEN = 200
const MAX_CIPHER_LEN = 12_000

function validateStoredField(value: string): string | null {
  const cipher = looksLikeAsymmetricCiphertext(value)
  const max = cipher ? MAX_CIPHER_LEN : MAX_PLAINTEXT_LEN
  if (!value || value.length > max) return "Field too long"
  if (cipher && value.length < 48) return "Invalid ciphertext"
  return null
}

export async function GET() {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const rows = await prisma.payeeDisplayAlias.findMany({
    where: { userId: session.user.id },
    orderBy: { updatedAt: "desc" },
  })

  return NextResponse.json(
    rows.map((r) => ({
      id: r.id,
      sourceLookupKey: r.sourceLookupKey,
      sourceNormalized: r.sourceNormalized,
      canonicalPayee: r.canonicalPayee,
    })),
  )
}

export async function POST(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  let body: unknown
  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: "Invalid JSON" }, { status: 400 })
  }
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "Invalid body" }, { status: 400 })
  }

  const raw = body as Record<string, unknown>
  let sourceLookupKey: string
  let sourceNormalized: string
  let canonicalPayee: string

  const encCanonical =
    typeof raw.canonicalPayee === "string" ? raw.canonicalPayee.trim() : ""
  const encSourceNorm =
    typeof raw.sourceNormalized === "string" ? raw.sourceNormalized.trim() : ""
  const lookupFromClient =
    typeof raw.sourceLookupKey === "string" ? raw.sourceLookupKey.trim() : ""

  if (looksLikeAsymmetricCiphertext(encCanonical)) {
    if (!lookupFromClient.startsWith(ALIAS_LOOKUP_PREFIX)) {
      return NextResponse.json({ error: "sourceLookupKey required for encrypted alias" }, { status: 400 })
    }
    if (!looksLikeAsymmetricCiphertext(encSourceNorm)) {
      return NextResponse.json({ error: "Encrypted sourceNormalized required" }, { status: 400 })
    }
    for (const field of [lookupFromClient, encSourceNorm, encCanonical]) {
      const err = validateStoredField(field)
      if (err) return NextResponse.json({ error: err }, { status: 400 })
    }
    sourceLookupKey = lookupFromClient
    sourceNormalized = encSourceNorm
    canonicalPayee = encCanonical
  } else {
    const sourceLabel =
      typeof raw.sourceLabel === "string" ? raw.sourceLabel.trim() : ""
    const canonicalPlain = encCanonical
    if (!sourceLabel || !canonicalPlain) {
      return NextResponse.json(
        { error: "sourceLabel and canonicalPayee are required" },
        { status: 400 },
      )
    }
    if (
      sourceLabel.length > MAX_PLAINTEXT_LEN ||
      canonicalPlain.length > MAX_PLAINTEXT_LEN
    ) {
      return NextResponse.json({ error: "Field too long" }, { status: 400 })
    }
    const norm = normalizePayeeKey(sourceLabel)
    if (norm.length < 2) {
      return NextResponse.json({ error: "sourceLabel too short after normalization" }, { status: 400 })
    }
    sourceLookupKey = legacyPayeeAliasLookupKey(norm)
    sourceNormalized = norm
    canonicalPayee = canonicalPlain
  }

  const row = await prisma.payeeDisplayAlias.upsert({
    where: {
      userId_sourceLookupKey: {
        userId: session.user.id,
        sourceLookupKey,
      },
    },
    create: {
      userId: session.user.id,
      sourceLookupKey,
      sourceNormalized,
      canonicalPayee,
    },
    update: {
      sourceNormalized,
      canonicalPayee,
    },
  })

  return NextResponse.json(
    {
      id: row.id,
      sourceLookupKey: row.sourceLookupKey,
      sourceNormalized: row.sourceNormalized,
      canonicalPayee: row.canonicalPayee,
    },
    { status: 201 },
  )
}

export async function DELETE(req: NextRequest) {
  const session = await auth()
  if (!session?.user?.id) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }

  const id = req.nextUrl.searchParams.get("id")
  if (!id) {
    return NextResponse.json({ error: "id required" }, { status: 400 })
  }

  const result = await prisma.payeeDisplayAlias.deleteMany({
    where: { id, userId: session.user.id },
  })

  if (result.count === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 })
  }

  return NextResponse.json({ ok: true })
}