import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { looksLikeAsymmetricCiphertext } from "@/lib/crypto"
import { normalizePayeeKey } from "@/lib/payee-canonical"
import {
  isValidEncryptedAliasLookupKey,
  legacyPayeeAliasLookupKey,
} from "@/lib/payee-alias-storage"

const MAX_CIPHER_LEN = 12_000

function validateCiphertextField(value: string): string | null {
  if (!value || value.length > MAX_CIPHER_LEN) return "Field too long"
  if (!looksLikeAsymmetricCiphertext(value) || value.length < 48) {
    return "Encrypted field required"
  }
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

  if (typeof raw.sourceLabel === "string" && raw.sourceLabel.trim()) {
    return NextResponse.json({ error: "Plaintext alias writes are not allowed" }, { status: 400 })
  }

  const sourceLookupKey =
    typeof raw.sourceLookupKey === "string" ? raw.sourceLookupKey.trim().toLowerCase() : ""
  const sourceNormalized =
    typeof raw.sourceNormalized === "string" ? raw.sourceNormalized.trim() : ""
  const canonicalPayee =
    typeof raw.canonicalPayee === "string" ? raw.canonicalPayee.trim() : ""

  if (!isValidEncryptedAliasLookupKey(sourceLookupKey)) {
    return NextResponse.json({ error: "Invalid sourceLookupKey" }, { status: 400 })
  }

  for (const field of [sourceNormalized, canonicalPayee]) {
    const err = validateCiphertextField(field)
    if (err) return NextResponse.json({ error: err }, { status: 400 })
  }

  const migrationLabel =
    typeof raw.migrationSourceLabel === "string" ? raw.migrationSourceLabel.trim() : ""
  if (migrationLabel) {
    const norm = normalizePayeeKey(migrationLabel)
    if (norm.length >= 2) {
      await prisma.payeeDisplayAlias.deleteMany({
        where: {
          userId: session.user.id,
          sourceLookupKey: legacyPayeeAliasLookupKey(norm),
        },
      })
    }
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